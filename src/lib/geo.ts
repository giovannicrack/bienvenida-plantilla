// Utilidades geográficas: distancia, interpolación por círculo máximo, rumbo.

export interface LatLon {
  lat: number;
  lon: number;
}

const R_KM = 6371;
const toRad = (d: number) => (d * Math.PI) / 180;
const toDeg = (r: number) => (r * 180) / Math.PI;

export function haversineKm(a: LatLon, b: LatLon): number {
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R_KM * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Punto intermedio sobre el círculo máximo entre a y b (f entre 0 y 1). */
export function greatCirclePoint(a: LatLon, b: LatLon, f: number): LatLon {
  const t = Math.max(0, Math.min(1, f));
  const φ1 = toRad(a.lat), λ1 = toRad(a.lon), φ2 = toRad(b.lat), λ2 = toRad(b.lon);
  const d = haversineKm(a, b) / R_KM;
  if (d < 1e-9) return { ...a };
  const A = Math.sin((1 - t) * d) / Math.sin(d);
  const B = Math.sin(t * d) / Math.sin(d);
  const x = A * Math.cos(φ1) * Math.cos(λ1) + B * Math.cos(φ2) * Math.cos(λ2);
  const y = A * Math.cos(φ1) * Math.sin(λ1) + B * Math.cos(φ2) * Math.sin(λ2);
  const z = A * Math.sin(φ1) + B * Math.sin(φ2);
  return { lat: toDeg(Math.atan2(z, Math.sqrt(x * x + y * y))), lon: toDeg(Math.atan2(y, x)) };
}

export function greatCirclePath(a: LatLon, b: LatLon, steps = 64): LatLon[] {
  const out: LatLon[] = [];
  for (let i = 0; i <= steps; i++) out.push(greatCirclePoint(a, b, i / steps));
  return out;
}

export function bearingDeg(a: LatLon, b: LatLon): number {
  const φ1 = toRad(a.lat), φ2 = toRad(b.lat), Δλ = toRad(b.lon - a.lon);
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/** Fracción del recorrido a→b más cercana a p (aproximada por muestreo). */
export function progressAlong(a: LatLon, b: LatLon, p: LatLon, steps = 128): number {
  let best = 0, bestD = Infinity;
  for (let i = 0; i <= steps; i++) {
    const d = haversineKm(greatCirclePoint(a, b, i / steps), p);
    if (d < bestD) { bestD = d; best = i / steps; }
  }
  return best;
}

/** Distancia mínima (km) de p al círculo máximo a→b. */
export function distanceToRouteKm(a: LatLon, b: LatLon, p: LatLon): number {
  return haversineKm(greatCirclePoint(a, b, progressAlong(a, b, p)), p);
}

export function isValidLatLon(p: { lat?: unknown; lon?: unknown }): p is LatLon {
  return (
    typeof p.lat === "number" && typeof p.lon === "number" &&
    Number.isFinite(p.lat) && Number.isFinite(p.lon) &&
    Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180 &&
    !(p.lat === 0 && p.lon === 0)
  );
}
