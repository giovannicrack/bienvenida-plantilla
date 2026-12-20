// AirLabs (https://airlabs.co/docs/flight) — proveedor de respaldo opcional.
// Sólo se usa si hay AIRLABS_KEY. Una consulta por fetchLeg.

import type { LegConfig } from "../../config-types";
import { normalizeIso, toMs } from "../../time";
import type { FlightStatus, NormalizedLeg } from "../../types";
import { fetchJson, ProviderError, type FlightProvider } from "../provider";

export interface AirLabsFlight {
  flight_iata?: string;
  flight_icao?: string;
  dep_iata?: string;
  arr_iata?: string;
  status?: string;
  dep_time_utc?: string;
  dep_estimated_utc?: string;
  dep_actual_utc?: string;
  arr_time_utc?: string;
  arr_estimated_utc?: string;
  arr_actual_utc?: string;
  lat?: number;
  lng?: number;
  alt?: number; // metros
  speed?: number; // km/h
  dir?: number;
  updated?: number; // epoch s
  percent?: number;
}

export function normalizeAirLabs(r: AirLabsFlight, leg: LegConfig, fetchedAt: string): NormalizedLeg {
  const s = (r.status ?? "").toLowerCase();
  const actualDeparture = normalizeIso(r.dep_actual_utc);
  const actualArrival = normalizeIso(r.arr_actual_utc);
  let status: FlightStatus;
  if (s.includes("cancel")) status = "cancelled";
  else if (s.includes("divert")) status = "diverted";
  else if (s === "landed" || actualArrival) status = "landed";
  else if (s === "en-route" || s === "active" || actualDeparture) status = "active";
  else if (s === "scheduled") status = "scheduled";
  else status = "unknown";

  const hasPos = typeof r.lat === "number" && typeof r.lng === "number";
  return {
    ident: r.flight_icao ?? r.flight_iata ?? leg.ident,
    status,
    scheduledDeparture: normalizeIso(r.dep_time_utc),
    estimatedDeparture: normalizeIso(r.dep_estimated_utc),
    actualDeparture: actualDeparture ?? (status === "active" ? normalizeIso(r.dep_estimated_utc) : undefined),
    scheduledArrival: normalizeIso(r.arr_time_utc),
    estimatedArrival: normalizeIso(r.arr_estimated_utc),
    actualArrival,
    origin: r.dep_iata,
    destination: r.arr_iata,
    divertedTo: status === "diverted" ? r.arr_iata : undefined,
    progressPercent: r.percent,
    position:
      hasPos && status === "active"
        ? {
            lat: r.lat!,
            lon: r.lng!,
            altitudeFt: typeof r.alt === "number" ? Math.round(r.alt * 3.28084) : undefined,
            groundspeedKt: typeof r.speed === "number" ? Math.round(r.speed / 1.852) : undefined,
            heading: r.dir,
            at: normalizeIso(r.updated) ?? fetchedAt,
            source: "provider",
          }
        : undefined,
    provider: "airlabs",
    fetchedAt,
  };
}

type AirLabsBody = { response?: AirLabsFlight; error?: { message?: string; code?: string } };

async function queryAirLabs(param: "flight_icao" | "flight_iata", value: string, key: string, ctx: Parameters<FlightProvider["fetchLeg"]>[1]) {
  const url = `https://airlabs.co/api/v9/flight?${param}=${encodeURIComponent(value)}&api_key=${encodeURIComponent(key)}`;
  if (!(await ctx.reserve(1))) throw new ProviderError("quota", "Cupo de consultas agotado");
  const body = (await fetchJson(url, { headers: { accept: "application/json" } }, ctx)) as AirLabsBody;
  if (body?.error) {
    const code = body.error.code ?? "";
    if (/key|auth|unknown_api/i.test(code)) throw new ProviderError("auth", body.error.message ?? code);
    if (/limit/i.test(code)) throw new ProviderError("rate_limited", body.error.message ?? code);
    if (/not_found|no_data|unknown_flight/i.test(code)) return null;
    throw new ProviderError("http", body.error.message ?? "Error de AirLabs");
  }
  const r = body?.response;
  return r && typeof r === "object" && Object.keys(r).length > 0 ? r : null;
}

export const airLabsProvider: FlightProvider = {
  name: "airlabs",
  countsQuota: true,
  configured: () => Boolean(process.env.AIRLABS_KEY),
  async fetchLeg(leg, ctx) {
    const key = process.env.AIRLABS_KEY;
    if (!key) throw new ProviderError("not_configured", "Falta AIRLABS_KEY");
    // Primero por código ICAO (XYZ1234); si AirLabs no lo conoce, por IATA (XY1234).
    let r = await queryAirLabs("flight_icao", leg.ident, key, ctx);
    if (!r && leg.flightNumber && leg.flightNumber !== leg.ident) r = await queryAirLabs("flight_iata", leg.flightNumber, key, ctx);
    if (!r) throw new ProviderError("empty", "AirLabs no devolvió datos para ese vuelo");
    // AirLabs devuelve el vuelo "actual" de ese número: verificar que sea el de nuestra fecha.
    const dep = toMs(normalizeIso(r.dep_time_utc));
    const target = toMs(leg.scheduledDeparture)!;
    if (dep !== null && Math.abs(dep - target) > 18 * 3600_000)
      throw new ProviderError("empty", "AirLabs devolvió el vuelo de otro día");
    return normalizeAirLabs(r, leg, new Date(ctx.now).toISOString());
  },
};
