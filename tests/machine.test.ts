import { describe, expect, it } from "vitest";
import type { LegConfig } from "@/lib/config-types";
import type { NormalizedLeg } from "@/lib/types";
import { evalLegs } from "@/lib/tracker/legs";
import { autoState, effectiveState, stepState, timelineEntries, timelineIndex } from "@/lib/tracker/machine";
import { HOUR, MIN, iso } from "./helpers";

const DEP = Date.parse("2027-03-11T00:30:00Z");
const ARR = Date.parse("2027-03-11T13:15:00Z");
const leg: LegConfig = {
  flightNumber: "XY1234", ident: "XYZ1234", date: "2027-03-11", originIata: "BCN", destIata: "EZE",
  scheduledDeparture: iso(DEP), scheduledArrival: iso(ARR),
};
const api = { windowBeforeMin: 180, departedStateMinutes: 20, scheduleFallback: true };
const data = (over: Partial<NormalizedLeg>, fetchedAt: number): NormalizedLeg => ({
  ident: "XYZ1234", status: "scheduled", provider: "test", fetchedAt: iso(fetchedAt), ...over,
});
const state = (now: number, d: (NormalizedLeg | null)[] = [null], legs = [leg], a = api) =>
  autoState(evalLegs(legs, d, now, a), now, a);

describe("máquina de estados: automáticos", () => {
  it("AT_ORIGIN antes de T−3h y AT_AIRPORT después", () => {
    expect(state(DEP - 4 * HOUR).state).toBe("AT_ORIGIN");
    expect(state(DEP - 3 * HOUR - MIN).state).toBe("AT_ORIGIN");
    expect(state(DEP - 3 * HOUR).state).toBe("AT_AIRPORT");
    expect(state(DEP - MIN).state).toBe("AT_AIRPORT");
  });

  it("DEPARTED apenas despega (dato de la API) y luego IN_FLIGHT", () => {
    const now = DEP + 30 * MIN;
    const d = data({ status: "active", actualDeparture: iso(DEP + 20 * MIN) }, now);
    expect(state(now, [d]).state).toBe("DEPARTED");
    expect(state(DEP + 2 * HOUR, [data({ status: "active", actualDeparture: iso(DEP + 20 * MIN) }, DEP + 2 * HOUR)]).state).toBe("IN_FLIGHT");
  });

  it("si la API dice que todavía no despegó (demora), sigue en el aeropuerto aunque pasó el horario", () => {
    const now = DEP + 40 * MIN;
    const d = data({ status: "scheduled", estimatedDeparture: iso(DEP + 90 * MIN) }, now);
    const r = state(now, [d]);
    expect(r.state).toBe("AT_AIRPORT");
    expect(r.issue).toBe("delayed");
  });

  it("LANDED con dato de aterrizaje", () => {
    const now = ARR + 5 * MIN;
    const d = data({ status: "landed", actualDeparture: iso(DEP), actualArrival: iso(ARR) }, now);
    expect(state(now, [d]).state).toBe("LANDED");
  });

  it("sin datos: estima por horario (marcado estimado)", () => {
    const r = state(DEP + HOUR);
    expect(r.state).toBe("IN_FLIGHT");
    expect(r.estimated).toBe(true);
    expect(state(ARR + MIN).state).toBe("LANDED");
  });

  it("sin datos y sin fallback de horario: se queda en el aeropuerto", () => {
    expect(state(DEP + HOUR, [null], [leg], { ...api, scheduleFallback: false }).state).toBe("AT_AIRPORT");
  });

  it("datos viejos (API caída): complementa con la mejor estimación", () => {
    const d = data({ status: "active", actualDeparture: iso(DEP), estimatedArrival: iso(ARR + 20 * MIN) }, DEP + HOUR);
    expect(state(ARR + 10 * MIN, [d]).state).toBe("IN_FLIGHT"); // todavía no llegó la ETA demorada
    const r = state(ARR + 30 * MIN, [d]);
    expect(r.state).toBe("LANDED");
    expect(r.estimated).toBe(true);
  });

  it("vuelo cancelado o desviado: se informa el problema", () => {
    const now = DEP - HOUR;
    expect(state(now, [data({ status: "cancelled" }, now)]).issue).toBe("cancelled");
    const d2 = data({ status: "diverted", actualDeparture: iso(DEP), divertedTo: "MVD" }, DEP + 5 * HOUR);
    const r = state(DEP + 5 * HOUR, [d2]);
    expect(r.issue).toBe("diverted");
    expect(r.state).toBe("IN_FLIGHT");
  });

  it("con escala: CONNECTION entre tramos", () => {
    const leg1: LegConfig = { ...leg, destIata: "MAD", scheduledArrival: iso(DEP + 80 * MIN) };
    const leg2: LegConfig = { ...leg, originIata: "MAD", scheduledDeparture: iso(DEP + 3 * HOUR), scheduledArrival: iso(ARR + 2 * HOUR) };
    const now = DEP + 2 * HOUR;
    const d1 = data({ status: "landed", actualDeparture: iso(DEP), actualArrival: iso(DEP + 80 * MIN) }, now);
    const r = state(now, [d1, data({ status: "scheduled" }, now)], [leg1, leg2]);
    expect(r.state).toBe("CONNECTION");
    expect(r.legIndex).toBe(1);
    const d2 = data({ status: "active", actualDeparture: iso(DEP + 3 * HOUR) }, DEP + 4 * HOUR);
    expect(state(DEP + 4 * HOUR, [d1, d2], [leg1, leg2]).state).toBe("IN_FLIGHT");
  });
});

describe("máquina de estados: manuales y forzados", () => {
  const auto = { state: "IN_FLIGHT" as const, legIndex: 0, estimated: false, issue: null };
  it("el override manual gana sobre el automático (adelante o atrás)", () => {
    expect(effectiveState({ auto, control: { override: { state: "LEFT_AIRPORT", at: "" } }, recuerdo: false, now: 0, venueEtaMs: null, nearbyMinutes: 15 }).state).toBe("LEFT_AIRPORT");
    expect(effectiveState({ auto, control: { override: { state: "AT_AIRPORT", at: "" } }, recuerdo: false, now: 0, venueEtaMs: null, nearbyMinutes: 15 }).state).toBe("AT_AIRPORT");
    expect(effectiveState({ auto, control: { override: null }, recuerdo: false, now: 0, venueEtaMs: null, nearbyMinutes: 15 })).toEqual({ state: "IN_FLIGHT", source: "auto" });
  });

  it("ON_ROAD pasa solo a NEARBY cuando faltan ≤ 15 min", () => {
    const o = { override: { state: "ON_ROAD" as const, at: "" } };
    expect(effectiveState({ auto, control: o, recuerdo: false, now: 0, venueEtaMs: 20 * MIN, nearbyMinutes: 15 }).state).toBe("ON_ROAD");
    expect(effectiveState({ auto, control: o, recuerdo: false, now: 0, venueEtaMs: 15 * MIN, nearbyMinutes: 15 }).state).toBe("NEARBY");
  });

  it("modo recuerdo congela en ARRIVED", () => {
    expect(effectiveState({ auto, control: { override: { state: "AT_ORIGIN", at: "" } }, recuerdo: true, now: 0, venueEtaMs: null, nearbyMinutes: 15 })).toEqual({ state: "ARRIVED", source: "recuerdo" });
  });

  it("stepState recorre todos los estados y salta CONNECTION si es directo", () => {
    expect(stepState("IN_FLIGHT", 1, 1)).toBe("LANDED");
    expect(stepState("IN_FLIGHT", 1, 2)).toBe("CONNECTION");
    expect(stepState("AT_ORIGIN", -1, 1)).toBe("AT_ORIGIN");
    expect(stepState("NEARBY", 1, 1)).toBe("ARRIVED");
    expect(stepState("ARRIVED", 1, 1)).toBe("ARRIVED");
  });

  it("línea de tiempo con escala ubica el tramo correcto", () => {
    const entries = timelineEntries(2);
    expect(entries.map((e) => e.key)).toContain("CONNECTION:1");
    expect(entries[timelineIndex(entries, "IN_FLIGHT", 1)].key).toBe("IN_FLIGHT:1");
    expect(timelineIndex(entries, "CONNECTION", 1)).toBeLessThan(timelineIndex(entries, "IN_FLIGHT", 1));
  });
});
