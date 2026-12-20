// FlightAware AeroAPI v4 — proveedor principal.
// Docs: https://www.flightaware.com/aeroapi/portal/documentation
// Plan Personal: US$5/mes gratis; GET /flights/{ident} ≈ US$0,005 por consulta.
// Cada fetchLeg hace UNA consulta.

import type { LegConfig } from "../../config-types";
import { normalizeIso, toMs } from "../../time";
import type { FlightPosition, FlightStatus, NormalizedLeg } from "../../types";
import { fetchJson, ProviderError, type FlightProvider, type ProviderContext } from "../provider";

const BASE = "https://aeroapi.flightaware.com/aeroapi";

interface AeroAirport {
  code?: string;
  code_iata?: string | null;
  code_icao?: string | null;
}

export interface AeroFlight {
  ident?: string;
  fa_flight_id?: string;
  cancelled?: boolean;
  diverted?: boolean;
  status?: string;
  origin?: AeroAirport | null;
  destination?: AeroAirport | null;
  scheduled_out?: string | null;
  estimated_out?: string | null;
  actual_out?: string | null;
  scheduled_off?: string | null;
  estimated_off?: string | null;
  actual_off?: string | null;
  scheduled_on?: string | null;
  estimated_on?: string | null;
  actual_on?: string | null;
  scheduled_in?: string | null;
  estimated_in?: string | null;
  actual_in?: string | null;
  progress_percent?: number | null;
  last_position?: {
    latitude?: number;
    longitude?: number;
    altitude?: number; // cientos de pies
    groundspeed?: number; // nudos
    heading?: number;
    timestamp?: string;
  } | null;
}

const iata = (a?: AeroAirport | null) => a?.code_iata ?? a?.code ?? undefined;

/** Elige, entre los vuelos devueltos, el que corresponde al tramo configurado. */
export function pickAeroFlight(flights: AeroFlight[], leg: LegConfig): AeroFlight | undefined {
  const target = toMs(leg.scheduledDeparture)!;
  const candidates = flights
    .map((f) => ({ f, dep: toMs(f.scheduled_out ?? f.scheduled_off ?? null) }))
    .filter((x) => x.dep !== null && Math.abs(x.dep - target) < 18 * 3600_000)
    .sort((a, b) => Math.abs(a.dep! - target) - Math.abs(b.dep! - target));
  const sameOrigin = candidates.find((x) => iata(x.f.origin) === leg.originIata);
  return (sameOrigin ?? candidates[0])?.f;
}

export function normalizeAero(f: AeroFlight, leg: LegConfig, fetchedAt: string): NormalizedLeg {
  const actualDeparture = normalizeIso(f.actual_off) ?? (f.progress_percent && f.progress_percent > 0 ? normalizeIso(f.actual_out) : undefined);
  const actualArrival = normalizeIso(f.actual_on) ?? normalizeIso(f.actual_in);
  let status: FlightStatus = "scheduled";
  if (f.cancelled) status = "cancelled";
  else if (actualArrival) status = f.diverted ? "diverted" : "landed";
  else if (f.diverted) status = "diverted";
  else if (actualDeparture) status = "active";
  else if (!f.scheduled_out && !f.scheduled_off) status = "unknown";

  let position: FlightPosition | undefined;
  const lp = f.last_position;
  if (lp && typeof lp.latitude === "number" && typeof lp.longitude === "number") {
    position = {
      lat: lp.latitude,
      lon: lp.longitude,
      altitudeFt: typeof lp.altitude === "number" ? lp.altitude * 100 : undefined,
      groundspeedKt: lp.groundspeed,
      heading: lp.heading,
      at: normalizeIso(lp.timestamp) ?? fetchedAt,
      source: "provider",
    };
  }

  return {
    ident: f.ident ?? leg.ident,
    status,
    scheduledDeparture: normalizeIso(f.scheduled_off) ?? normalizeIso(f.scheduled_out),
    estimatedDeparture: normalizeIso(f.estimated_off) ?? normalizeIso(f.estimated_out),
    actualDeparture,
    scheduledArrival: normalizeIso(f.scheduled_on) ?? normalizeIso(f.scheduled_in),
    estimatedArrival: normalizeIso(f.estimated_on) ?? normalizeIso(f.estimated_in),
    actualArrival,
    origin: iata(f.origin),
    destination: iata(f.destination),
    divertedTo: f.diverted ? iata(f.destination) : undefined,
    progressPercent: typeof f.progress_percent === "number" ? f.progress_percent : undefined,
    position,
    provider: "aeroapi",
    fetchedAt,
  };
}

export const aeroApiProvider: FlightProvider = {
  name: "aeroapi",
  countsQuota: true,
  configured: () => Boolean(process.env.AEROAPI_KEY),
  async fetchLeg(leg, ctx: ProviderContext) {
    const key = process.env.AEROAPI_KEY;
    if (!key) throw new ProviderError("not_configured", "Falta AEROAPI_KEY");
    const dep = toMs(leg.scheduledDeparture)!;
    const start = new Date(dep - 12 * 3600_000).toISOString().replace(/\.\d{3}Z$/, "Z");
    const end = new Date(dep + 12 * 3600_000).toISOString().replace(/\.\d{3}Z$/, "Z");
    const url = `${BASE}/flights/${encodeURIComponent(leg.ident)}?ident_type=designator&start=${start}&end=${end}`;
    if (!(await ctx.reserve(1))) throw new ProviderError("quota", "Cupo de consultas agotado");
    const body = (await fetchJson(url, { headers: { "x-apikey": key, accept: "application/json" } }, ctx)) as {
      flights?: AeroFlight[];
    };
    if (!body || !Array.isArray(body.flights)) throw new ProviderError("invalid", "Respuesta sin 'flights'");
    if (body.flights.length === 0) throw new ProviderError("empty", "La API no devolvió vuelos para ese número");
    const f = pickAeroFlight(body.flights, leg);
    if (!f) throw new ProviderError("empty", "Ningún vuelo coincide con la fecha configurada");
    return normalizeAero(f, leg, new Date(ctx.now).toISOString());
  },
};
