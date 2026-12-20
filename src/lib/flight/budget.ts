// Presupuesto de consultas: ventana de polling, intervalo adaptativo y guard.
// Funciones puras (fáciles de testear). El cupo real se reserva en la base.

import type { ApiConfig, LegConfig } from "../config-types";
import { getDb } from "../db";
import { arDayKey, arMonthKey, toMs } from "../time";
import type { FlightCache } from "../types";
import { activeLegIndex, evalLegs } from "../tracker/legs";

const MIN = 60_000;

export interface PollWindow {
  start: number;
  end: number;
}

/** Desde T−3h de la primera salida hasta 2 h después del aterrizaje estimado del último tramo
 *  (o 20 min después de aterrizar, lo que pase primero). */
export function pollingWindow(legs: LegConfig[], cache: FlightCache, now: number, api: ApiConfig): PollWindow {
  const evals = evalLegs(legs, cache.legs, now, { scheduleFallback: false });
  const first = evals[0];
  const last = evals[evals.length - 1];
  const start = first.schedDepMs - api.windowBeforeMin * MIN;
  let end = Math.min(last.arrMs + api.windowAfterMin * MIN, last.schedArrMs + api.maxWindowExtensionMin * MIN);
  const actualArr = toMs(last.data?.actualArrival);
  if (actualArr !== null) end = Math.min(end, actualArr + api.afterLandedMarginMin * MIN);
  return { start, end };
}

export type Phase = "before_window" | "pre_departure" | "connection" | "in_flight" | "landed" | "after_window";

export function flightPhase(legs: LegConfig[], cache: FlightCache, now: number, api: ApiConfig): { phase: Phase; legIndex: number; window: PollWindow } {
  const window = pollingWindow(legs, cache, now, api);
  const evals = evalLegs(legs, cache.legs, now, { scheduleFallback: false });
  const legIndex = activeLegIndex(evals);
  if (now < window.start) return { phase: "before_window", legIndex, window };
  if (now > window.end) return { phase: "after_window", legIndex, window };
  const e = evals[legIndex];
  if (e.landed) return { phase: "landed", legIndex, window };
  if (e.departed) return { phase: "in_flight", legIndex, window };
  return { phase: legIndex > 0 ? "connection" : "pre_departure", legIndex, window };
}

/** Intervalo (segundos) entre consultas: base según la fase, más espaciado si el cupo no alcanza
 *  para cubrir lo que queda de ventana. */
export function computeIntervalSec(opts: {
  phase: Phase;
  now: number;
  window: PollWindow;
  remainingCalls: number;
  callsPerRefresh?: number;
  api: ApiConfig;
}): number {
  const { phase, api } = opts;
  const base =
    phase === "in_flight" ? api.intervals.inFlightSec : phase === "connection" ? api.intervals.connectionSec : api.intervals.groundSec;
  if (opts.remainingCalls <= 0) return Number.POSITIVE_INFINITY;
  const remainingWindowSec = Math.max(0, (opts.window.end - opts.now) / 1000);
  const refreshes = Math.floor(opts.remainingCalls / (opts.callsPerRefresh ?? 1));
  const budgetSec = refreshes > 0 ? remainingWindowSec / refreshes : Number.POSITIVE_INFINITY;
  return Math.ceil(Math.max(base, budgetSec));
}

export type GuardReason =
  | "ok"
  | "recuerdo"
  | "pausada"
  | "sin_api_key"
  | "antes_de_ventana"
  | "despues_de_ventana"
  | "cupo_agotado"
  | "backoff"
  | "fresco";

export interface GuardInput {
  live: boolean;
  recuerdo: boolean;
  paused: boolean;
  providerConfigured: boolean;
  now: number;
  window: PollWindow;
  remainingCalls: number;
  intervalSec: number;
  fetchedAt: string | null;
  nextAllowedAt: string | null;
  force?: boolean;
}

/** Guard central: decide si está permitido consultar al proveedor AHORA. */
export function guard(i: GuardInput): GuardReason {
  if (i.recuerdo) return "recuerdo";
  if (i.paused) return "pausada";
  if (!i.providerConfigured) return "sin_api_key";
  if (i.now < i.window.start) return "antes_de_ventana";
  if (i.now > i.window.end) return "despues_de_ventana";
  if (i.live && i.remainingCalls <= 0) return "cupo_agotado";
  const next = toMs(i.nextAllowedAt);
  if (next !== null && i.now < next) return "backoff";
  const last = toMs(i.fetchedAt);
  if (!i.force && last !== null && i.now - last < i.intervalSec * 1000) return "fresco";
  return "ok";
}

/** Backoff exponencial ante fallas: 30 s, 1, 2, 4, 8 min… tope 15 min (en reloj del canal). */
export function backoffMs(consecutiveFailures: number): number {
  return Math.min(15 * MIN, 30_000 * 2 ** Math.max(0, consecutiveFailures - 1));
}

// ---------------------------------------------------------------------------
// Cupo persistente (sólo canal en vivo; siempre con hora REAL)
// ---------------------------------------------------------------------------

export async function usage(realNow: number) {
  const db = await getDb();
  const rows = await db.query<{ period: string; count: number }>(
    "select period, count from recibida_api_usage where period = any($1::text[])",
    [[`d:${arDayKey(realNow)}`, `m:${arMonthKey(realNow)}`, `t:${arDayKey(realNow)}`]],
  );
  const get = (p: string) => rows.find((r) => r.period === p)?.count ?? 0;
  return {
    day: get(`d:${arDayKey(realNow)}`),
    month: get(`m:${arMonthKey(realNow)}`),
    testDay: get(`t:${arDayKey(realNow)}`),
  };
}

export function remainingCalls(u: { day: number; month: number }, api: ApiConfig): number {
  return Math.max(0, Math.min(api.dailyCap - u.day, api.monthlyCap - u.month));
}

export async function reserveQuota(n: number, realNow: number, api: ApiConfig): Promise<boolean> {
  const db = await getDb();
  const rows = await db.query<{ r: { ok: boolean } }>("select recibida_reserve_quota($1, $2, $3, $4, $5) as r", [
    arDayKey(realNow),
    arMonthKey(realNow),
    n,
    api.dailyCap,
    api.monthlyCap,
  ]);
  return Boolean(rows[0]?.r?.ok);
}

/** Cupo aparte (y bajo) para la herramienta "probar proveedor" del admin. También descuenta del cupo normal. */
export async function reserveTestQuota(realNow: number, api: ApiConfig): Promise<boolean> {
  const db = await getDb();
  const t = await db.query<{ count: number }>(
    `insert into recibida_api_usage (period, count) values ($1, 1)
     on conflict (period) do update set count = recibida_api_usage.count + 1, updated_at = now()
     returning count`,
    [`t:${arDayKey(realNow)}`],
  );
  if ((t[0]?.count ?? Infinity) > api.providerTestDailyCap) return false;
  return reserveQuota(1, realNow, api);
}
