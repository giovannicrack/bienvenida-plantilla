// Proveedor simulado: reproduce un vuelo completo de forma determinística en
// función del reloj (simulado). Incluye una demora en la salida y una ETA que
// cambia durante el vuelo. Nunca gasta cupo.

import type { LegConfig } from "../../config-types";
import { airport } from "../../event";
import { bearingDeg, greatCirclePoint } from "../../geo";
import { toMs } from "../../time";
import type { NormalizedLeg, SimScenario } from "../../types";
import { ProviderError, type FlightProvider } from "../provider";

const MIN = 60_000;

/** Demora de salida por tramo según el escenario. */
export function mockDelayMin(scenario: SimScenario, legIndex: number): number {
  if (scenario === "escala") return legIndex === 0 ? 10 : 0;
  return legIndex === 0 ? 25 : 0;
}

/** Minutos que el avión "recupera" en vuelo (la ETA va bajando). */
const RECOVER_MIN = 15;

export function mockLeg(leg: LegConfig, legIndex: number, now: number, scenario: SimScenario): NormalizedLeg {
  const schedDep = toMs(leg.scheduledDeparture)!;
  const schedArr = toMs(leg.scheduledArrival)!;
  const delay = mockDelayMin(scenario, legIndex) * MIN;
  const dep = schedDep + delay;
  const duration = schedArr - schedDep;
  const arr = dep + duration - RECOVER_MIN * MIN;
  const fetchedAt = new Date(now).toISOString();
  const iso = (ms: number) => new Date(ms).toISOString();

  // La demora se "anuncia" 2 h antes de la salida programada.
  const delayKnown = now >= schedDep - 2 * 60 * MIN;
  const base: NormalizedLeg = {
    ident: leg.ident,
    status: "scheduled",
    scheduledDeparture: iso(schedDep),
    estimatedDeparture: iso(delayKnown ? dep : schedDep),
    scheduledArrival: iso(schedArr),
    estimatedArrival: iso(delayKnown ? schedArr + delay : schedArr),
    origin: leg.originIata,
    destination: leg.destIata,
    provider: "mock",
    fetchedAt,
  };
  if (now < dep) return base;

  if (now >= arr) {
    return { ...base, status: "landed", actualDeparture: iso(dep), actualArrival: iso(arr), estimatedArrival: iso(arr), progressPercent: 100 };
  }

  const p = (now - dep) / (arr - dep);
  const a = airport(leg.originIata);
  const b = airport(leg.destIata);
  const pos = greatCirclePoint(a, b, p);
  const ahead = greatCirclePoint(a, b, Math.min(1, p + 0.01));
  const flownMin = (now - dep) / MIN;
  const leftMin = (arr - now) / MIN;
  const altitudeFt = Math.round(Math.min(37000, flownMin * 1500, leftMin * 1200));
  const groundspeedKt = Math.round(Math.min(490, 160 + flownMin * 20, 140 + leftMin * 12));
  const estimatedArrival = dep + duration - RECOVER_MIN * MIN * Math.min(1, p * 1.5);

  return {
    ...base,
    status: "active",
    actualDeparture: iso(dep),
    estimatedArrival: iso(estimatedArrival),
    progressPercent: Math.round(p * 100),
    position: {
      lat: pos.lat,
      lon: pos.lon,
      altitudeFt,
      groundspeedKt,
      heading: Math.round(bearingDeg(pos, ahead)),
      at: fetchedAt,
      source: "mock",
    },
  };
}

export const mockProvider: FlightProvider = {
  name: "mock",
  countsQuota: false,
  configured: () => true,
  async fetchLeg(leg, ctx) {
    const scenario = ctx.sim?.scenario ?? "directo";
    if (scenario === "fallas" && ctx.sim && ctx.sim.callNumber % ctx.sim.failEvery === 0) {
      throw new ProviderError("http", `Falla simulada (consulta #${ctx.sim.callNumber})`);
    }
    return mockLeg(leg, ctx.legIndex, ctx.now, scenario);
  },
};
