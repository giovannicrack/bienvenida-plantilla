import { describe, expect, it, beforeEach } from "vitest";
import { cfg } from "@/lib/event";
import { defaultFlightCache } from "@/lib/db/kv";
import { backoffMs, computeIntervalSec, flightPhase, guard, pollingWindow, remainingCalls, reserveQuota, reserveTestQuota, usage } from "@/lib/flight/budget";
import type { LegConfig } from "@/lib/config-types";
import { freshDb, HOUR, MIN, iso } from "./helpers";

const DEP = Date.parse("2027-03-11T00:30:00Z");
const ARR = Date.parse("2027-03-11T13:15:00Z");
const legs: LegConfig[] = [{ flightNumber: "XY1234", ident: "XYZ1234", date: "2027-03-11", originIata: "BCN", destIata: "EZE", scheduledDeparture: iso(DEP), scheduledArrival: iso(ARR) }];
const api = cfg.api;

describe("ventana de polling", () => {
  it("va de T−3h a aterrizaje estimado + 2h", () => {
    const w = pollingWindow(legs, defaultFlightCache(1), DEP, api);
    expect(w.start).toBe(DEP - 3 * HOUR);
    expect(w.end).toBe(ARR + 2 * HOUR);
  });

  it("se extiende si la API informa demora, con tope", () => {
    const cache = defaultFlightCache(1);
    cache.legs[0] = { ident: "x", status: "active", actualDeparture: iso(DEP + 2 * HOUR), estimatedArrival: iso(ARR + 2 * HOUR), provider: "t", fetchedAt: iso(DEP) };
    expect(pollingWindow(legs, cache, DEP, api).end).toBe(ARR + 4 * HOUR);
    cache.legs[0] = { ...cache.legs[0]!, estimatedArrival: iso(ARR + 30 * HOUR) };
    expect(pollingWindow(legs, cache, DEP, api).end).toBe(ARR + api.maxWindowExtensionMin * MIN);
  });

  it("termina 20 min después de aterrizar (lo que pase primero)", () => {
    const cache = defaultFlightCache(1);
    cache.legs[0] = { ident: "x", status: "landed", actualDeparture: iso(DEP), actualArrival: iso(ARR - 30 * MIN), provider: "t", fetchedAt: iso(ARR) };
    expect(pollingWindow(legs, cache, ARR, api).end).toBe(ARR - 10 * MIN);
  });
});

describe("guard: nunca consultar fuera de ventana", () => {
  const base = {
    live: true, recuerdo: false, paused: false, providerConfigured: true, window: { start: DEP - 3 * HOUR, end: ARR + 2 * HOUR },
    remainingCalls: 100, intervalSec: 120, fetchedAt: null, nextAllowedAt: null,
  };
  it("rechaza antes del día del vuelo y después de la ventana", () => {
    expect(guard({ ...base, now: Date.parse("2027-03-10T12:00:00Z") })).toBe("antes_de_ventana");
    expect(guard({ ...base, now: DEP - 3 * HOUR - 1 })).toBe("antes_de_ventana");
    expect(guard({ ...base, now: DEP - 3 * HOUR })).toBe("ok");
    expect(guard({ ...base, now: ARR + 2 * HOUR + 1 })).toBe("despues_de_ventana");
  });
  it("respeta pausa, recuerdo, falta de key, cupo, backoff e intervalo", () => {
    const now = DEP;
    expect(guard({ ...base, now, paused: true })).toBe("pausada");
    expect(guard({ ...base, now, recuerdo: true })).toBe("recuerdo");
    expect(guard({ ...base, now, providerConfigured: false })).toBe("sin_api_key");
    expect(guard({ ...base, now, remainingCalls: 0 })).toBe("cupo_agotado");
    expect(guard({ ...base, now, live: false, remainingCalls: 0 })).toBe("ok"); // la simulación no usa cupo
    expect(guard({ ...base, now, nextAllowedAt: iso(now + MIN) })).toBe("backoff");
    expect(guard({ ...base, now, fetchedAt: iso(now - 60_000) })).toBe("fresco");
    expect(guard({ ...base, now, fetchedAt: iso(now - 121_000) })).toBe("ok");
    expect(guard({ ...base, now, fetchedAt: iso(now - 60_000), force: true })).toBe("ok");
  });
});

describe("intervalo adaptativo", () => {
  const window = { start: DEP - 3 * HOUR, end: ARR + 2 * HOUR };
  it("~2 min en vuelo y ~5 min en tierra si sobra cupo", () => {
    expect(computeIntervalSec({ phase: "in_flight", now: DEP, window, remainingCalls: 800, api })).toBe(120);
    expect(computeIntervalSec({ phase: "pre_departure", now: DEP - 2 * HOUR, window, remainingCalls: 800, api })).toBe(300);
  });
  it("se espacia para que el cupo alcance hasta el final de la ventana", () => {
    const now = DEP; // quedan 14h45m = 53.100 s
    const sec = computeIntervalSec({ phase: "in_flight", now, window, remainingCalls: 100, api });
    expect(sec).toBe(531);
    expect((window.end - now) / 1000 / sec).toBeLessThanOrEqual(100);
    expect(computeIntervalSec({ phase: "in_flight", now, window, remainingCalls: 0, api })).toBe(Infinity);
  });
  it("con el cupo por defecto, una ventana completa entra holgada", () => {
    // Simula toda la ventana consultando con el intervalo vigente y cuenta las consultas.
    let now = window.start, calls = 0;
    while (now <= window.end) {
      const phase = now < DEP ? "pre_departure" : "in_flight";
      const sec = computeIntervalSec({ phase, now, window, remainingCalls: api.dailyCap - calls, api });
      calls++;
      now += sec * 1000;
    }
    expect(calls).toBeLessThan(api.dailyCap);
    expect(calls).toBeGreaterThan(300);
  });
  it("backoff exponencial con tope de 15 min", () => {
    expect(backoffMs(1)).toBe(30_000);
    expect(backoffMs(2)).toBe(60_000);
    expect(backoffMs(10)).toBe(15 * MIN);
  });
  it("fase según datos", () => {
    expect(flightPhase(legs, defaultFlightCache(1), DEP - 5 * HOUR, api).phase).toBe("before_window");
    expect(flightPhase(legs, defaultFlightCache(1), DEP - HOUR, api).phase).toBe("pre_departure");
  });
});

describe("cupo persistente", () => {
  beforeEach(async () => {
    await freshDb();
  });
  it("nunca supera el tope diario ni el mensual", async () => {
    const small = { ...api, dailyCap: 5, monthlyCap: 7 };
    const now = DEP;
    const results = await Promise.all(Array.from({ length: 20 }, () => reserveQuota(1, now, small)));
    expect(results.filter(Boolean)).toHaveLength(5);
    const u = await usage(now);
    expect(u.day).toBe(5);
    expect(remainingCalls(u, small)).toBe(0);
    // al día siguiente queda el resto del mensual (2)
    const tomorrow = now + 24 * HOUR;
    const r2 = await Promise.all(Array.from({ length: 5 }, () => reserveQuota(1, tomorrow, small)));
    expect(r2.filter(Boolean)).toHaveLength(2);
  });
  it("la herramienta de prueba tiene su propio tope bajo", async () => {
    const small = { ...api, providerTestDailyCap: 2 };
    expect(await reserveTestQuota(DEP, small)).toBe(true);
    expect(await reserveTestQuota(DEP, small)).toBe(true);
    expect(await reserveTestQuota(DEP, small)).toBe(false);
    expect((await usage(DEP)).day).toBe(2);
  });
});
