// ============================================================================
// ENSAYO GENERAL (npm run ensayo)
// Recorre la simulación completa de punta a punta, con el mismo código que
// corre el día del evento: reloj simulado → proveedor mock → refresco con lock
// → máquina de estados → acciones del admin. Verifica los 9 estados, que la
// simulación no toque a los invitados y que no se gaste cupo real.
// ============================================================================

import { beforeEach, describe, expect, it } from "vitest";
import { cfg } from "@/lib/event";
import { runAction } from "@/lib/admin";
import { maybeRefresh } from "@/lib/flight/refresh";
import { buildPublicState } from "@/lib/tracker/state";
import { getSimClock, simLegs } from "@/lib/sim";
import { usage } from "@/lib/flight/budget";
import { getFlightCache } from "@/lib/db/kv";
import { freshDb } from "./helpers";

const MIN = 60_000;

async function simStep(minutes: number) {
  await runAction("sim", { action: "sim", op: "jump", minutes });
  await maybeRefresh("sim", { source: "ensayo", force: true });
  return buildPublicState("sim");
}

async function simAt(targetMs: number) {
  const clock = await getSimClock();
  const delta = Math.round((targetMs - clock.simAnchorMs) / MIN);
  return simStep(delta);
}

describe("ENSAYO GENERAL", () => {
  beforeEach(async () => {
    await freshDb();
  });

  it("vuelo directo: recorre los 9 estados (automáticos + manuales)", async () => {
    await runAction("sim", { action: "sim", op: "reset", scenario: "directo" });
    const legs = simLegs("directo");
    const dep = Date.parse(legs[0].scheduledDeparture);
    const arr = Date.parse(legs[legs.length - 1].scheduledArrival);
    const seen: string[] = [];
    const push = <T extends { state: string }>(s: T): T => {
      if (seen[seen.length - 1] !== s.state) seen.push(s.state);
      return s;
    };

    push(await buildPublicState("sim")); // AT_ORIGIN
    push(await simAt(dep - 2 * 60 * MIN)); // AT_AIRPORT
    const delayed = push(await simAt(dep + 10 * MIN)); // todavía en tierra: demora de 25 min
    expect(delayed.state).toBe("AT_AIRPORT");
    expect(delayed.issue).toBeNull(); // 25 min no es "demora" para el cartel (umbral 30)
    push(await simAt(dep + 30 * MIN)); // DEPARTED
    const mid = push(await simAt(dep + 6 * 60 * MIN)); // IN_FLIGHT
    expect(mid.legs[0].position).not.toBeNull();
    push(await simAt(arr + 15 * MIN)); // LANDED

    // Tramo final manejado por el admin
    await runAction("sim", { action: "leftAirport" });
    push(await buildPublicState("sim"));
    await runAction("sim", { action: "locality", index: 3 });
    const road = push(await buildPublicState("sim"));
    expect(road.detail).toMatch(/Pasando por .+\. Llega en ~\d+ min/);
    await runAction("sim", { action: "message", text: "Paramos a tomar un cafecito ☕" });
    expect((await buildPublicState("sim")).message?.text).toContain("cafecito");
    const last = cfg.route[legs[legs.length - 1].destIata].length - 1;
    await runAction("sim", { action: "locality", index: last });
    push(await buildPublicState("sim")); // NEARBY automático (≤ 15 min)
    await runAction("sim", { action: "arrived" });
    const end = push(await buildPublicState("sim"));

    expect(seen).toEqual(["AT_ORIGIN", "AT_AIRPORT", "DEPARTED", "IN_FLIGHT", "LANDED", "LEFT_AIRPORT", "ON_ROAD", "NEARBY", "ARRIVED"]);
    expect(end.timeline.every((t) => t.status !== "upcoming")).toBe(true);

    // Un envío de ubicación automática que llega tarde no "des-entrega"
    const late = await runAction("sim", { action: "gps", lat: -33.0, lon: -60.7 });
    expect(late).toMatchObject({ ignored: true });
    expect((await buildPublicState("sim")).state).toBe("ARRIVED");

    // Forzar hacia atrás y volver a automático
    await runAction("sim", { action: "setState", state: "IN_FLIGHT" });
    expect((await buildPublicState("sim")).state).toBe("IN_FLIGHT");
    await runAction("sim", { action: "auto" });
    expect((await buildPublicState("sim")).state).toBe("LANDED");

    // Los invitados no vieron nada y no se gastó cupo real
    const live = await buildPublicState("live");
    expect(live.channel).toBe("live");
    expect(live.message).toBeNull();
    expect(["AT_ORIGIN", "AT_AIRPORT"]).toContain(live.state);
    expect((await usage(Date.now())).day).toBe(0);
    expect((await usage(dep)).day).toBe(0);
    expect((await getFlightCache("live", cfg.legs.length)).totalProviderCalls).toBe(0);
  });

  it("con escala: pasa por CONNECTION", async () => {
    await runAction("sim", { action: "sim", op: "reset", scenario: "escala" });
    const legs = simLegs("escala");
    expect(legs).toHaveLength(2);
    const seen: string[] = [];
    const check = async (ms: number) => {
      const s = await simAt(ms);
      if (seen[seen.length - 1] !== s.state) seen.push(s.state);
    };
    await check(Date.parse(legs[0].scheduledDeparture) + 40 * MIN);
    await check(Date.parse(legs[0].scheduledArrival) + 30 * MIN);
    await check(Date.parse(legs[1].scheduledDeparture) + 3 * 60 * MIN);
    await check(Date.parse(legs[1].scheduledArrival) + 30 * MIN);
    expect(seen).toEqual(["IN_FLIGHT", "CONNECTION", "IN_FLIGHT", "LANDED"]);
  });

  it("con fallas de API: degrada sin romperse y registra los errores", async () => {
    await runAction("sim", { action: "sim", op: "reset", scenario: "fallas" });
    const legs = simLegs("fallas");
    const dep = Date.parse(legs[0].scheduledDeparture);
    let failures = 0;
    for (let m = 60; m <= 8 * 60; m += 20) {
      await runAction("sim", { action: "sim", op: "jump", minutes: 0 });
      const clock = await getSimClock();
      const target = dep + m * MIN;
      await runAction("sim", { action: "sim", op: "jump", minutes: Math.round((target - clock.simAnchorMs) / MIN) });
      const r = await maybeRefresh("sim", { source: "ensayo", force: true });
      if (r.outcome === "failed") failures++;
      const s = await buildPublicState("sim");
      expect(["DEPARTED", "IN_FLIGHT"]).toContain(s.state);
    }
    expect(failures).toBeGreaterThan(0);
    const cache = await getFlightCache("sim", legs.length);
    expect(cache.legs[0]?.status).toBe("active");
  });
});
