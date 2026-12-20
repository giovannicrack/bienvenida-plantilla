// ADSB.lol — posición en vivo gratis por callsign (datos comunitarios ADS-B).
// No usa API key ni gasta cupo. Sin cobertura en medio del océano: si no hay
// dato, el mapa estima la posición por tiempo sobre el círculo máximo.

import { isValidLatLon } from "../../geo";
import type { FlightPosition } from "../../types";
import { fetchJson, type ProviderContext } from "../provider";

interface AdsbAircraft {
  flight?: string;
  lat?: number;
  lon?: number;
  alt_baro?: number | "ground";
  gs?: number;
  track?: number;
  seen_pos?: number;
}

export function normalizeAdsb(body: unknown, callsign: string, nowMs: number): FlightPosition | null {
  const b = body as { ac?: AdsbAircraft[]; now?: number };
  if (!b || !Array.isArray(b.ac)) return null;
  const want = callsign.trim().toUpperCase();
  const ac = b.ac.find((a) => (a.flight ?? "").trim().toUpperCase() === want) ?? b.ac[0];
  if (!ac || !isValidLatLon({ lat: ac.lat, lon: ac.lon })) return null;
  const base = typeof b.now === "number" ? b.now : nowMs;
  const at = new Date(base - (ac.seen_pos ?? 0) * 1000).toISOString();
  return {
    lat: ac.lat!,
    lon: ac.lon!,
    altitudeFt: typeof ac.alt_baro === "number" ? ac.alt_baro : 0,
    groundspeedKt: ac.gs,
    heading: ac.track,
    at,
    source: "adsb",
  };
}

export async function fetchAdsbPosition(callsign: string, ctx: ProviderContext): Promise<FlightPosition | null> {
  const body = await fetchJson(
    `https://api.adsb.lol/v2/callsign/${encodeURIComponent(callsign.trim())}`,
    { headers: { accept: "application/json", "user-agent": "recibida-tracker/1.0" } },
    ctx,
  );
  return normalizeAdsb(body, callsign, Date.now());
}
