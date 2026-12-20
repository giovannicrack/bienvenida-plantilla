// Tramo final por ruta: por localidad (lista de config) o por ubicación GPS.

import type { RoutePoint } from "../config-types";
import { haversineKm, type LatLon } from "../geo";
import type { RoadProgress } from "../types";

const MIN = 60_000;

export function localityProgress(route: RoutePoint[], index: number, now: number): RoadProgress {
  const p = route[Math.max(0, Math.min(route.length - 1, index))];
  return {
    mode: "locality",
    label: p.name,
    minutesRemaining: p.minutesToDestination,
    at: new Date(now).toISOString(),
    lat: p.lat,
    lon: p.lon,
    source: "config",
    localityIndex: index,
  };
}

/** Localidad conocida más cercana (incluye el destino final). */
export function nearestPlace(route: RoutePoint[], venue: { name: string } & LatLon, p: LatLon) {
  const places = [...route, { name: venue.name, lat: venue.lat, lon: venue.lon, minutesToDestination: 0 }];
  let best = places[0];
  let bestKm = Infinity;
  for (const pl of places) {
    const d = haversineKm(pl, p);
    if (d < bestKm) { bestKm = d; best = pl; }
  }
  return { place: best, km: bestKm };
}

/** Minutos en línea recta × factor de ruta ÷ velocidad promedio. */
export function straightLineMinutes(from: LatLon, to: LatLon, avgKmh: number): number {
  const km = haversineKm(from, to) * 1.25;
  return Math.max(1, Math.round((km / Math.max(10, avgKmh)) * 60));
}

/** Tiempo de manejo vía OSRM público (gratis). null si falla. */
export async function osrmMinutes(from: LatLon, to: LatLon, fetchImpl: typeof fetch = fetch): Promise<number | null> {
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${from.lon},${from.lat};${to.lon},${to.lat}?overview=false`;
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(5000), headers: { "user-agent": "recibida-tracker/1.0" } });
    if (!res.ok) return null;
    const body = (await res.json()) as { code?: string; routes?: { duration?: number }[] };
    const sec = body.routes?.[0]?.duration;
    if (body.code !== "Ok" || typeof sec !== "number" || !Number.isFinite(sec)) return null;
    return Math.max(1, Math.round(sec / 60));
  } catch {
    return null;
  }
}

export async function gpsProgress(opts: {
  position: LatLon;
  venue: { name: string } & LatLon;
  route: RoutePoint[];
  avgKmh: number;
  now: number;
  fetchImpl?: typeof fetch;
}): Promise<RoadProgress> {
  const { position, venue, route } = opts;
  const routed = await osrmMinutes(position, venue, opts.fetchImpl);
  const minutes = routed ?? straightLineMinutes(position, venue, opts.avgKmh);
  const { place, km } = nearestPlace(route, venue, position);
  const label = km < 15 ? place.name : `${Math.round(km)} km de ${place.name}`;
  return {
    mode: "gps",
    label,
    minutesRemaining: minutes,
    at: new Date(opts.now).toISOString(),
    lat: position.lat,
    lon: position.lon,
    source: routed !== null ? "osrm" : "straight",
  };
}

/** Hora estimada de llegada al destino según el último dato de ruta. */
export function roadEtaMs(road: RoadProgress): number {
  return Date.parse(road.at) + road.minutesRemaining * MIN;
}
