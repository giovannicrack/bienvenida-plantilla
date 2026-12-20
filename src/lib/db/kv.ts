// Almacenamiento clave-valor (jsonb) para estado chico: control del tracker,
// cache del vuelo, ajustes, reloj de la simulación.

import { getDb } from "./index";
import type { AppSettings, Channel, FlightCache, SimClock, TrackerControl } from "../types";

// Los parámetros JSON se pasan como texto ($n::text::jsonb): así se comporta igual
// con postgres.js (producción) y PGlite (local). Con "$n::jsonb" postgres.js vuelve
// a serializar el string y queda guardado como texto JSON en vez de objeto.

/** Tolera valores viejos guardados como texto JSON (doble codificación). */
function decode<T>(v: unknown): T | null {
  let out = v;
  for (let i = 0; i < 3 && typeof out === "string" && /^\s*[[{"]/.test(out); i++) {
    try {
      out = JSON.parse(out);
    } catch {
      break;
    }
  }
  return (out ?? null) as T | null;
}

export async function kvGet<T>(key: string): Promise<T | null> {
  const db = await getDb();
  const rows = await db.query<{ value: unknown }>("select value from recibida_kv where key = $1", [key]);
  return decode<T>(rows[0]?.value);
}

export async function kvSet<T>(key: string, value: T): Promise<void> {
  const db = await getDb();
  await db.query(
    `insert into recibida_kv (key, value, updated_at) values ($1, $2::text::jsonb, now())
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [key, JSON.stringify(value)],
  );
}

/** Mezcla superficial (jsonb ||) de forma atómica. */
export async function kvPatch<T extends object>(key: string, patch: Partial<T>, defaults: T): Promise<T> {
  const db = await getDb();
  const rows = await db.query<{ value: T }>(
    `insert into recibida_kv (key, value, updated_at) values ($1, $2::text::jsonb || $3::text::jsonb, now())
     on conflict (key) do update set value = (case when jsonb_typeof(recibida_kv.value) = 'object' then recibida_kv.value else $2::text::jsonb end) || $3::text::jsonb, updated_at = now()
     returning value`,
    [key, JSON.stringify(defaults), JSON.stringify(patch)],
  );
  const merged = decode<T>(rows[0].value);
  return { ...defaults, ...(merged && typeof merged === "object" && !Array.isArray(merged) ? merged : {}) };
}

// ---------------------------------------------------------------------------

export const defaultControl = (): TrackerControl => ({
  override: null,
  message: null,
  etaOverride: null,
  road: null,
  leftAirportAt: null,
  apiPaused: false,
  history: [],
});

export const defaultFlightCache = (legCount: number): FlightCache => ({
  legs: Array.from({ length: legCount }, () => null),
  fetchedAt: null,
  lastAttemptAt: null,
  lastError: null,
  consecutiveFailures: 0,
  nextAllowedAt: null,
  providerUsed: null,
  totalProviderCalls: 0,
  totalRefreshes: 0,
});

export const defaultSettings = (): AppSettings => ({
  recuerdo: false,
  wallRevealed: false,
  quizOpen: true,
  bingoOpen: false,
  requireApproval: true,
  driveFolderUrl: null,
  quizQuestions: null,
});

export async function getControl(channel: Channel): Promise<TrackerControl> {
  return { ...defaultControl(), ...((await kvGet<TrackerControl>(`tracker:${channel}`)) ?? {}) };
}

export function patchControl(channel: Channel, patch: Partial<TrackerControl>) {
  return kvPatch<TrackerControl>(`tracker:${channel}`, patch, defaultControl());
}

export async function getFlightCache(channel: Channel, legCount: number): Promise<FlightCache> {
  const c = await kvGet<FlightCache>(`flight:${channel}`);
  const base = defaultFlightCache(legCount);
  if (!c) return base;
  const legs = Array.from({ length: legCount }, (_, i) => c.legs?.[i] ?? null);
  return { ...base, ...c, legs };
}

export function setFlightCache(channel: Channel, cache: FlightCache) {
  return kvSet(`flight:${channel}`, cache);
}

export async function getSettings(): Promise<AppSettings> {
  return { ...defaultSettings(), ...((await kvGet<AppSettings>("settings")) ?? {}) };
}

export function patchSettings(patch: Partial<AppSettings>) {
  return kvPatch<AppSettings>("settings", patch, defaultSettings());
}

export async function getSimClockRaw(): Promise<SimClock | null> {
  return kvGet<SimClock>("sim:clock");
}

export function setSimClock(clock: SimClock) {
  return kvSet("sim:clock", clock);
}
