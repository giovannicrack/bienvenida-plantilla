"use client";

import { useMemo } from "react";
import type { PublicState, PackageState } from "@/lib/types";
import { greatCirclePoint, progressAlong, type LatLon } from "@/lib/geo";
import { usePoll } from "@/lib/client/hooks";

/** Lee el estado cacheado. Invitados: cada 15 s. Simulación (admin): cada 2 s. */
export function useTracker(channel: "live" | "sim" = "live") {
  const url = channel === "sim" ? "/api/state?channel=sim" : "/api/state";
  // Con el token: el tracker en vivo sólo responde a invitados aprobados.
  const poll = usePoll<PublicState>(url, channel === "sim" ? 2000 : 15000);
  return poll;
}

const AIR: PackageState[] = ["DEPARTED", "IN_FLIGHT"];
const ROAD: PackageState[] = ["LEFT_AIRPORT", "ON_ROAD", "NEARBY"];

export type Phase = "origin" | "air" | "connection" | "landed" | "road" | "arrived";

export function phaseOf(s: PackageState): Phase {
  if (AIR.includes(s)) return "air";
  if (s === "CONNECTION") return "connection";
  if (s === "LANDED") return "landed";
  if (ROAD.includes(s)) return "road";
  if (s === "ARRIVED") return "arrived";
  return "origin";
}

/** Posición del paquete en `now` (reloj del canal): interpola entre actualizaciones. */
export function packagePosition(st: PublicState, now: number): (LatLon & { phase: Phase; progress: number }) {
  const phase = phaseOf(st.state);
  const leg = st.legs[Math.min(st.activeLeg, st.legs.length - 1)];
  const last = st.legs[st.legs.length - 1];
  if (phase === "arrived") return { lat: st.venue.lat, lon: st.venue.lon, phase, progress: 1 };
  if (phase === "origin") return { ...pick(st.legs[0].origin), phase, progress: 0 };
  if (phase === "connection") return { ...pick(leg.origin), phase, progress: 0 };
  if (phase === "landed") return { ...pick(last.destination), phase, progress: 1 };

  if (phase === "air") {
    const a = pick(leg.origin);
    const b = pick(leg.destination);
    const dep = Date.parse(leg.departure);
    const arr = Date.parse(leg.arrival);
    let p: number;
    const pos = leg.position;
    if (pos && !pos.estimated) {
      // Desde el último punto real, sigue hacia destino al ritmo que falta.
      const at = Date.parse(pos.at);
      const p0 = progressAlong(a, b, pos);
      const f = arr > at ? Math.min(1, Math.max(0, (now - at) / (arr - at))) : 0;
      p = p0 + (1 - p0) * f;
    } else {
      p = arr > dep ? (now - dep) / (arr - dep) : 0;
    }
    p = Math.min(0.995, Math.max(0.005, p));
    return { ...greatCirclePoint(a, b, p), phase, progress: p };
  }

  // Ruta: interpola por minutos restantes a lo largo de las localidades.
  const route = [...st.roadRoute, { name: st.venue.name, lat: st.venue.lat, lon: st.venue.lon, minutes: 0 }];
  const etaMs = st.eta.venue ? Date.parse(st.eta.venue) : null;
  if (st.road?.mode === "gps" && st.road.lat !== undefined && st.road.lon !== undefined) {
    const start = Date.parse(st.road.at);
    const f = etaMs && etaMs > start ? Math.min(1, Math.max(0, (now - start) / (etaMs - start))) : 0;
    return {
      lat: st.road.lat + (st.venue.lat - st.road.lat) * f,
      lon: st.road.lon + (st.venue.lon - st.road.lon) * f,
      phase,
      progress: f,
    };
  }
  if (!etaMs || route.length < 2) return { ...route[0], phase, progress: 0 };
  const mins = [...st.roadRoute.map((r) => r.minutes), 0];
  const totalMin = mins[0] || 1;
  const remaining = Math.max(0, (etaMs - now) / 60000);
  if (remaining >= mins[0]) return { ...route[0], phase, progress: 0 };
  for (let i = 0; i < route.length - 1; i++) {
    if (remaining <= mins[i] && remaining >= mins[i + 1]) {
      const f = mins[i] === mins[i + 1] ? 1 : (mins[i] - remaining) / (mins[i] - mins[i + 1]);
      return {
        lat: route[i].lat + (route[i + 1].lat - route[i].lat) * f,
        lon: route[i].lon + (route[i + 1].lon - route[i].lon) * f,
        phase,
        progress: 1 - remaining / totalMin,
      };
    }
  }
  return { lat: st.venue.lat, lon: st.venue.lon, phase, progress: 1 };
}

function pick(a: { lat: number; lon: number }): LatLon {
  return { lat: a.lat, lon: a.lon };
}

export function useStatePhase(st: PublicState | null) {
  return useMemo(() => (st ? phaseOf(st.state) : null), [st]);
}
