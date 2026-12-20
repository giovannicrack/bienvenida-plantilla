import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cfg } from "@/lib/event";
import { getFlightCache, patchControl, patchSettings } from "@/lib/db/kv";
import { maybeRefresh, providerRegistry, refreshHooks, type ChannelCtx } from "@/lib/flight/refresh";
import { ProviderError, type FlightProvider } from "@/lib/flight/provider";
import { usage } from "@/lib/flight/budget";
import { buildPublicState } from "@/lib/tracker/state";
import { mockLeg } from "@/lib/flight/providers/mock";
import { freshDb, HOUR, MIN } from "./helpers";

const legs = cfg.legs;
const DEP = Date.parse(legs[0].scheduledDeparture);
const ctxAt = (now: number): ChannelCtx => ({ now, rate: 1, legs, clock: null });
const original = { ...providerRegistry };

function fakeProvider(impl: (now: number) => Promise<ReturnType<typeof mockLeg>>, opts: { countsQuota?: boolean; delayMs?: number } = {}) {
  const p: FlightProvider & { calls: number } = {
    name: "aeroapi",
    countsQuota: opts.countsQuota ?? true,
    configured: () => true,
    calls: 0,
    async fetchLeg(leg, ctx) {
      p.calls++;
      if (!(await ctx.reserve(1))) throw new ProviderError("quota", "sin cupo");
      if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs));
      return impl(ctx.now);
    },
  };
  return p;
}

describe("refresco single-flight", () => {
  beforeEach(async () => {
    await freshDb();
    refreshHooks.adsbEnabled = false;
    process.env.FLIGHT_PROVIDER = "aeroapi";
  });
  afterEach(() => {
    Object.assign(providerRegistry, original);
    delete process.env.FLIGHT_PROVIDER;
  });

  it("CERO consultas antes de la ventana (días antes del vuelo)", async () => {
    const p = fakeProvider(async (now) => mockLeg(legs[0], 0, now, "directo"));
    providerRegistry.aeroapi = p;
    providerRegistry.airlabs = { ...p, configured: () => false };
    for (const now of [Date.parse("2027-03-08T12:00:00Z"), DEP - 3 * HOUR - MIN]) {
      const r = await maybeRefresh("live", { ctx: ctxAt(now), realNow: now });
      expect(r.outcome).toBe("antes_de_ventana");
    }
    expect(p.calls).toBe(0);
  });

  it("100 invitados leyendo a la vez → 1 sola consulta al proveedor", async () => {
    const p = fakeProvider(async (now) => mockLeg(legs[0], 0, now, "directo"), { delayMs: 150 });
    providerRegistry.aeroapi = p;
    providerRegistry.airlabs = { ...p, configured: () => false };
    const now = DEP + HOUR;
    const results = await Promise.all(
      Array.from({ length: 100 }, () => maybeRefresh("live", { ctx: ctxAt(now), realNow: now, source: "guest" })),
    );
    expect(p.calls).toBe(1);
    expect(results.filter((r) => r.outcome === "refreshed")).toHaveLength(1);
    expect((await usage(now)).day).toBe(1);
    // y los 100 estados públicos salen del cache sin consultar
    await Promise.all(Array.from({ length: 100 }, () => buildPublicState("live", ctxAt(now))));
    expect(p.calls).toBe(1);
    // dentro del intervalo: nada
    await maybeRefresh("live", { ctx: ctxAt(now + 60_000), realNow: now + 60_000 });
    expect(p.calls).toBe(1);
    // vencido el intervalo (2 min en vuelo): una más
    await Promise.all(Array.from({ length: 50 }, () => maybeRefresh("live", { ctx: ctxAt(now + 125_000), realNow: now + 125_000 })));
    expect(p.calls).toBe(2);
  });

  it("falla de la API: conserva el último estado, registra el error y hace backoff", async () => {
    let fail = false;
    const p = fakeProvider(async (now) => {
      if (fail) throw new ProviderError("http", "HTTP 500");
      return mockLeg(legs[0], 0, now, "directo");
    });
    providerRegistry.aeroapi = p;
    providerRegistry.airlabs = { ...p, configured: () => false };
    const t0 = DEP + HOUR;
    expect((await maybeRefresh("live", { ctx: ctxAt(t0), realNow: t0 })).outcome).toBe("refreshed");
    fail = true;
    const t1 = t0 + 3 * MIN;
    const r = await maybeRefresh("live", { ctx: ctxAt(t1), realNow: t1 });
    expect(r.outcome).toBe("failed");
    const cache = await getFlightCache("live", 1);
    expect(cache.legs[0]?.status).toBe("active"); // último dato conocido
    expect(cache.consecutiveFailures).toBe(1);
    expect(cache.lastError?.message).toContain("500");
    // backoff: 10 s después no reintenta
    expect((await maybeRefresh("live", { ctx: ctxAt(t1 + 10_000), realNow: t1 + 10_000 })).outcome).toBe("backoff");
    const st = await buildPublicState("live", ctxAt(t1 + 10_000));
    expect(st.state).toBe("IN_FLIGHT");
  });

  it("timeout, datos vacíos y basura no rompen nada", async () => {
    const cases: (() => Promise<never>)[] = [
      async () => { throw new ProviderError("timeout", "La API no respondió a tiempo"); },
      async () => { throw new ProviderError("empty", "sin vuelos"); },
      async () => { throw new ProviderError("invalid", "JSON roto"); },
    ];
    for (const c of cases) {
      await freshDb();
      const p = fakeProvider(c);
      providerRegistry.aeroapi = p;
      providerRegistry.airlabs = { ...p, configured: () => false };
      const t = DEP - 30 * MIN;
      const r = await maybeRefresh("live", { ctx: ctxAt(t), realNow: t });
      expect(r.outcome).toBe("failed");
      const st = await buildPublicState("live", ctxAt(t));
      expect(st.state).toBe("AT_AIRPORT");
      // sin datos, pasado el horario: estima por horario y lo marca
      const later = await buildPublicState("live", ctxAt(DEP + HOUR));
      expect(later.state).toBe("IN_FLIGHT");
      expect(later.estimated).toBe(true);
    }
  });

  it("si el principal falla usa el respaldo", async () => {
    // Principal y respaldo según la config (hoy: airlabs → aeroapi)
    const primary = cfg.api.provider;
    const fallback = cfg.api.fallbackProvider!;
    process.env.FLIGHT_PROVIDER = primary;
    providerRegistry[primary] = { ...fakeProvider(async () => { throw new ProviderError("http", "HTTP 503"); }), name: primary };
    providerRegistry[fallback] = { ...fakeProvider(async (now) => mockLeg(legs[0], 0, now, "directo")), name: fallback };
    const r = await maybeRefresh("live", { ctx: ctxAt(DEP + HOUR), realNow: DEP + HOUR });
    expect(r.outcome).toBe("refreshed");
    expect((await getFlightCache("live", 1)).providerUsed).toBe(fallback);
  });

  it("datos de otro vuelo/fecha se descartan", async () => {
    const p = fakeProvider(async (now) => ({ ...mockLeg(legs[0], 0, now, "directo"), origin: "JFK" }));
    providerRegistry.aeroapi = p;
    providerRegistry.airlabs = { ...p, configured: () => false };
    const r = await maybeRefresh("live", { ctx: ctxAt(DEP), realNow: DEP });
    expect(r.outcome).toBe("failed");
    expect((await getFlightCache("live", 1)).lastError?.kind).toBe("invalid");
  });

  it("pausa de emergencia y modo recuerdo cortan las consultas", async () => {
    const p = fakeProvider(async (now) => mockLeg(legs[0], 0, now, "directo"));
    providerRegistry.aeroapi = p;
    providerRegistry.airlabs = { ...p, configured: () => false };
    await patchControl("live", { apiPaused: true });
    expect((await maybeRefresh("live", { ctx: ctxAt(DEP), realNow: DEP })).outcome).toBe("pausada");
    await patchControl("live", { apiPaused: false });
    await patchSettings({ recuerdo: true });
    expect((await maybeRefresh("live", { ctx: ctxAt(DEP), realNow: DEP })).outcome).toBe("recuerdo");
    expect(p.calls).toBe(0);
  });

  it("cupo agotado: no consulta más", async () => {
    const p = fakeProvider(async (now) => mockLeg(legs[0], 0, now, "directo"));
    providerRegistry.aeroapi = p;
    providerRegistry.airlabs = { ...p, configured: () => false };
    const { getDb } = await import("@/lib/db");
    const { arDayKey } = await import("@/lib/time");
    const db = await getDb();
    await db.query("insert into recibida_api_usage(period,count) values ($1,$2)", [`d:${arDayKey(DEP)}`, cfg.api.dailyCap]);
    expect((await maybeRefresh("live", { ctx: ctxAt(DEP), realNow: DEP })).outcome).toBe("cupo_agotado");
    expect(p.calls).toBe(0);
  });

  it("la simulación no gasta cupo real", async () => {
    const now = DEP + HOUR;
    const r = await maybeRefresh("sim", { ctx: { now, rate: 60, legs, clock: null }, realNow: now });
    expect(r.outcome).toBe("refreshed");
    expect((await usage(now)).day).toBe(0);
    expect((await getFlightCache("sim", 1)).providerUsed).toBe("mock");
    expect((await getFlightCache("live", 1)).fetchedAt).toBeNull();
  });
});
