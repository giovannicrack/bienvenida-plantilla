// Evaluación de los tramos aéreos: ¿despegó?, ¿aterrizó?, horarios más probables.
// La usan tanto la máquina de estados como el presupuesto de consultas.

import type { ApiConfig, LegConfig } from "../config-types";
import { toMs } from "../time";
import type { NormalizedLeg } from "../types";

const MIN = 60_000;
/** Si el dato tiene más de esto, se lo considera viejo y se complementa con el horario. */
export const STALE_DATA_MIN = 30;

export interface LegEval {
  departed: boolean;
  landed: boolean;
  depMs: number; // salida real o mejor estimación
  arrMs: number; // llegada real o mejor estimación
  schedDepMs: number;
  schedArrMs: number;
  /** true si el estado se dedujo del horario porque no hay datos frescos. */
  estimated: boolean;
  issue: "cancelled" | "diverted" | "delayed" | null;
  data: NormalizedLeg | null;
}

export function evalLeg(leg: LegConfig, data: NormalizedLeg | null, now: number, api: Pick<ApiConfig, "scheduleFallback">): LegEval {
  const schedDepMs = toMs(leg.scheduledDeparture)!;
  const schedArrMs = toMs(leg.scheduledArrival)!;
  const duration = schedArrMs - schedDepMs;

  if (!data) {
    const fb = api.scheduleFallback;
    return {
      departed: fb && now >= schedDepMs,
      landed: fb && now >= schedArrMs,
      depMs: schedDepMs,
      arrMs: schedArrMs,
      schedDepMs,
      schedArrMs,
      estimated: fb && now >= schedDepMs,
      issue: null,
      data: null,
    };
  }

  const depMs =
    toMs(data.actualDeparture) ?? toMs(data.estimatedDeparture) ?? toMs(data.scheduledDeparture) ?? schedDepMs;
  let arrMs = toMs(data.actualArrival) ?? toMs(data.estimatedArrival) ?? null;
  // Dato raro o ausente → duración programada. Mejor la del proveedor (sabe de escalas: LPA → EZE dura menos).
  const provDur = (toMs(data.scheduledArrival) ?? 0) - (toMs(data.scheduledDeparture) ?? 0);
  if (arrMs === null || arrMs <= depMs) arrMs = depMs + (provDur > 3600_000 && provDur < 24 * 3600_000 ? provDur : duration);

  let landed = data.status === "landed" || Boolean(data.actualArrival);
  let departed = landed || data.status === "active" || Boolean(data.actualDeparture);
  let estimated = false;

  // Datos viejos (la API dejó de responder): complementar con la mejor estimación.
  const fetchedMs = toMs(data.fetchedAt) ?? 0;
  const stale = now - fetchedMs > STALE_DATA_MIN * MIN;
  if (stale && api.scheduleFallback && data.status !== "cancelled") {
    if (!departed && now >= depMs) { departed = true; estimated = true; }
    if (!landed && now >= arrMs) { landed = true; estimated = true; }
  }

  let issue: LegEval["issue"] = null;
  if (data.status === "cancelled") issue = "cancelled";
  else if (data.status === "diverted") issue = "diverted";
  else if (!departed && depMs - schedDepMs > 30 * MIN) issue = "delayed";

  return { departed, landed, depMs, arrMs, schedDepMs, schedArrMs, estimated, issue, data };
}

export function evalLegs(legs: LegConfig[], data: (NormalizedLeg | null)[], now: number, api: Pick<ApiConfig, "scheduleFallback">) {
  return legs.map((l, i) => evalLeg(l, data[i] ?? null, now, api));
}

/** Índice del tramo "en juego": el primero que no aterrizó (o el último). */
export function activeLegIndex(evals: LegEval[]): number {
  const i = evals.findIndex((e) => !e.landed);
  return i === -1 ? evals.length - 1 : i;
}
