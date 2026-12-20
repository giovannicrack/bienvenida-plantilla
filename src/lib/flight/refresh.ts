// Refresco perezoso con bloqueo (single-flight).
//
// Cualquiera que pida el estado puede "despertar" un refresco, pero:
//  1. el guard decide si corresponde (ventana, cupo, pausa, intervalo, backoff);
//  2. un lock en la base garantiza que UN solo request consulte al proveedor;
//  3. los demás leen el cache. Los invitados nunca llaman a la API directo.

import { randomUUID } from "node:crypto";
import { cfg, activeProvider } from "../event";
import { getDb } from "../db";
import { getControl, getFlightCache, getSettings, setFlightCache } from "../db/kv";
import { distanceToRouteKm, haversineKm, isValidLatLon } from "../geo";
import { channelClock } from "../sim";
import { toMs } from "../time";
import type { Channel, FlightCache, NormalizedLeg, SimClock } from "../types";
import type { LegConfig } from "../config-types";
import { airport } from "../event";
import {
  backoffMs,
  computeIntervalSec,
  flightPhase,
  guard,
  remainingCalls,
  reserveQuota,
  usage,
  type GuardReason,
  type Phase,
  type PollWindow,
} from "./budget";
import { ProviderError, type FlightProvider, type ProviderContext } from "./provider";
import { aeroApiProvider } from "./providers/aeroapi";
import { airLabsProvider } from "./providers/airlabs";
import { mockProvider } from "./providers/mock";
import { fetchAdsbPosition } from "./providers/adsblol";

/** Registro de proveedores (los tests pueden reemplazarlos). */
export const providerRegistry: Record<string, FlightProvider> = {
  aeroapi: aeroApiProvider,
  airlabs: airLabsProvider,
  mock: mockProvider,
};

export const refreshHooks: { fetchImpl?: typeof fetch; adsbEnabled: boolean } = { adsbEnabled: true };

/** Proveedores a probar en orden. En "sim" siempre el mock. */
export function providerChain(channel: Channel): FlightProvider[] {
  if (channel === "sim") return [providerRegistry.mock];
  const names = [activeProvider(), cfg.api.fallbackProvider].filter((n, i, a): n is NonNullable<typeof n> => !!n && a.indexOf(n) === i);
  return names.map((n) => providerRegistry[n]).filter((p) => p && p.configured());
}

export interface ChannelCtx {
  now: number;
  rate: number;
  legs: LegConfig[];
  clock: SimClock | null;
}

export interface RefreshResult {
  outcome: GuardReason | "locked" | "refreshed" | "failed";
  phase: Phase;
  window: PollWindow;
  intervalSec: number;
  remainingCalls: number | null;
  error?: string;
}

const LOCK_TTL_MS = 30_000;

/** Revisa que los datos tengan sentido. Tira ProviderError("invalid") si no. Puede limpiar campos raros. */
export function sanitizeLeg(data: NormalizedLeg, leg: LegConfig, now: number): NormalizedLeg {
  const out = { ...data };
  const looksIata = (s?: string) => !!s && /^[A-Z]{3}$/.test(s);
  // Con escala técnica el proveedor informa el último tramo (LPA → EZE): es nuestro vuelo si llega a nuestro destino.
  const viaStop = !!out.origin && (leg.stops ?? []).includes(out.origin) && (!out.destination || out.destination === leg.destIata);
  if (looksIata(out.origin) && out.origin !== leg.originIata && !viaStop && out.status !== "diverted")
    throw new ProviderError("invalid", `El proveedor devolvió otro vuelo (origen ${out.origin})`);
  const schedDep = toMs(leg.scheduledDeparture)!;
  if (out.status === "landed" && now < schedDep - 6 * 3600_000)
    throw new ProviderError("invalid", "El proveedor devolvió un vuelo de otra fecha (ya aterrizado)");
  const dep = toMs(out.actualDeparture ?? out.estimatedDeparture);
  const arr = toMs(out.estimatedArrival);
  if (dep !== null && arr !== null && arr <= dep) out.estimatedArrival = undefined;
  if (out.position) {
    const a = airport(leg.originIata);
    const b = airport(leg.destIata);
    if (!isValidLatLon(out.position) || (out.status !== "diverted" && distanceToRouteKm(a, b, out.position) > 1500)) {
      out.position = undefined;
    }
  }
  // Sin hora estimada de llegada (AirLabs a veces no la da): calcularla con la posición y la velocidad
  // reales, más ~15 min de descenso y aproximación.
  const kt = out.position?.groundspeedKt;
  if (!out.estimatedArrival && out.status === "active" && out.position && kt && kt > 150) {
    const km = haversineKm(out.position, airport(leg.destIata));
    const posMs = toMs(out.position.at) ?? now;
    const eta = posMs + (km / (kt * 1.852)) * 3600_000 + 15 * 60_000;
    if (eta > now && eta < now + 18 * 3600_000) out.estimatedArrival = new Date(eta).toISOString();
  }
  return out;
}

async function logCall(channel: Channel, provider: string, ok: boolean, calls: number, ms: number, message: string) {
  try {
    const db = await getDb();
    await db.query(
      "insert into recibida_api_log (channel, provider, ok, calls, duration_ms, message) values ($1,$2,$3,$4,$5,$6)",
      [channel, provider, ok, calls, ms, message.slice(0, 300)],
    );
    if (Math.random() < 0.05) await db.query("delete from recibida_api_log where at < now() - interval '30 days'");
  } catch {
    // el log nunca debe romper el refresco
  }
}

/** Nunca dejar colgado un request: si el refresco tarda de más, se abandona (el lock vence solo). */
export function refreshWithTimeout(channel: Channel, opts: Parameters<typeof maybeRefresh>[1] = {}, ms = 25_000) {
  let t: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, rej) => {
    t = setTimeout(() => rej(new Error(`refresco ${channel} excedió ${ms} ms`)), ms);
  });
  return Promise.race([maybeRefresh(channel, opts), timeout]).finally(() => clearTimeout(t));
}

export async function maybeRefresh(
  channel: Channel,
  opts: { ctx?: ChannelCtx; realNow?: number; force?: boolean; source?: string } = {},
): Promise<RefreshResult> {
  const realNow = opts.realNow ?? Date.now();
  const ctx = opts.ctx ?? (await channelClock(channel, realNow));
  const live = channel === "live";
  const api = cfg.api;

  const [control, settings, cache0] = await Promise.all([getControl(channel), getSettings(), getFlightCache(channel, ctx.legs.length)]);
  const remaining = live ? remainingCalls(await usage(realNow), api) : Number.POSITIVE_INFINITY;
  const chain = providerChain(channel);

  const evaluate = (cache: FlightCache) => {
    const { phase, legIndex, window } = flightPhase(ctx.legs, cache, ctx.now, api);
    const intervalSec = computeIntervalSec({ phase, now: ctx.now, window, remainingCalls: live ? remaining : 1e9, api });
    const reason = guard({
      live,
      recuerdo: live && settings.recuerdo,
      paused: control.apiPaused,
      providerConfigured: chain.length > 0,
      now: ctx.now,
      window,
      remainingCalls: remaining,
      intervalSec,
      fetchedAt: cache.fetchedAt,
      nextAllowedAt: cache.nextAllowedAt,
      force: opts.force,
    });
    return { phase, legIndex, window, intervalSec, reason };
  };

  const first = evaluate(cache0);
  const base = { phase: first.phase, window: first.window, intervalSec: first.intervalSec, remainingCalls: live ? remaining : null };
  if (first.reason !== "ok") return { outcome: first.reason, ...base };

  const db = await getDb();
  const lockName = `refresh:${channel}`;
  const holder = randomUUID();
  const got = await db.query<{ ok: boolean }>("select recibida_try_lock($1, $2, $3) as ok", [lockName, holder, LOCK_TTL_MS]);
  if (!got[0]?.ok) return { outcome: "locked", ...base };

  try {
    // Re-chequear adentro del lock: otro request pudo haber refrescado recién.
    const cache = await getFlightCache(channel, ctx.legs.length);
    const again = evaluate(cache);
    if (again.reason !== "ok") return { outcome: again.reason, ...base };

    const legIndex = again.legIndex;
    const leg = ctx.legs[legIndex];
    const nowIso = new Date(ctx.now).toISOString();
    let result: NormalizedLeg | null = null;
    let used: string | null = null;
    let invocations = 0;
    let lastErr: ProviderError | null = null;

    for (const p of chain) {
      invocations++;
      const t0 = Date.now();
      let reserved = 0;
      const pctx: ProviderContext = {
        now: ctx.now,
        legIndex,
        signal: AbortSignal.timeout(api.requestTimeoutMs),
        fetchImpl: refreshHooks.fetchImpl,
        reserve: async (n) => {
          if (!live || !p.countsQuota) return true;
          const ok = await reserveQuota(n, realNow, api);
          if (ok) reserved += n;
          return ok;
        },
        sim: ctx.clock
          ? { scenario: ctx.clock.scenario, callNumber: cache.totalRefreshes + 1, failEvery: Math.max(2, ctx.clock.failEvery) }
          : undefined,
      };
      try {
        result = sanitizeLeg(await p.fetchLeg(leg, pctx), leg, ctx.now);
        used = p.name;
        await logCall(channel, p.name, true, reserved, Date.now() - t0, `${result.status} · tramo ${legIndex + 1} · ${opts.source ?? "?"}`);
        break;
      } catch (err) {
        lastErr = err instanceof ProviderError ? err : new ProviderError("http", (err as Error).message);
        await logCall(channel, p.name, false, reserved, Date.now() - t0, `${lastErr.kind}: ${lastErr.message}`);
        if (lastErr.kind === "quota") break;
      }
    }

    // Posición gratis por ADS-B si el proveedor no la trajo (sólo en vivo).
    if (result && live && result.status === "active" && !result.position && api.positionProvider === "adsblol" && refreshHooks.adsbEnabled) {
      try {
        const pos = await fetchAdsbPosition(leg.ident, {
          now: ctx.now,
          legIndex,
          signal: AbortSignal.timeout(4000),
          fetchImpl: refreshHooks.fetchImpl,
          reserve: async () => true,
        });
        if (pos && Date.now() - Date.parse(pos.at) < 20 * 60_000) {
          result = sanitizeLeg({ ...result, position: pos }, leg, ctx.now);
        }
      } catch {
        // sin cobertura o API caída: el mapa estima la posición
      }
    }

    const next: FlightCache = {
      ...cache,
      lastAttemptAt: nowIso,
      totalProviderCalls: cache.totalProviderCalls + invocations,
      totalRefreshes: cache.totalRefreshes + 1,
    };
    if (result) {
      const legs = [...cache.legs];
      // conservar la última posición conocida si esta respuesta no trae
      if (!result.position && legs[legIndex]?.position && result.status === "active") result.position = legs[legIndex]!.position;
      legs[legIndex] = result;
      Object.assign(next, { legs, fetchedAt: nowIso, lastError: null, consecutiveFailures: 0, nextAllowedAt: null, providerUsed: used });
      await setFlightCache(channel, next);
      return { outcome: "refreshed", ...base };
    }

    const failures = cache.consecutiveFailures + 1;
    const message = chain.length === 0 ? "Sin proveedor configurado" : lastErr?.message ?? "Error desconocido";
    Object.assign(next, {
      lastError: { at: nowIso, message, kind: lastErr?.kind ?? "http" },
      consecutiveFailures: failures,
      nextAllowedAt: new Date(ctx.now + backoffMs(failures)).toISOString(),
    });
    await setFlightCache(channel, next);
    return { outcome: "failed", ...base, error: message };
  } finally {
    await db.query("select recibida_release_lock($1, $2)", [lockName, holder]).catch(() => {});
  }
}
