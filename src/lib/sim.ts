// Reloj y escenarios de la simulación (canal "sim"). Nunca afecta a los invitados.

import type { LegConfig } from "./config-types";
import { cfg } from "./event";
import { getSimClockRaw, setSimClock } from "./db/kv";
import { toMs } from "./time";
import type { Channel, SimClock, SimScenario } from "./types";

const MIN = 60_000;

/** Tramos del escenario. "escala" agrega una conexión ficticia para ensayar CONNECTION. */
export function simLegs(scenario: SimScenario): LegConfig[] {
  if (scenario !== "escala") return cfg.legs;
  const first = cfg.legs[0];
  const last = cfg.legs[cfg.legs.length - 1];
  const dep = toMs(first.scheduledDeparture)!;
  const hub = first.originIata === "MAD" ? "LIS" : "MAD";
  const iso = (ms: number) => new Date(ms).toISOString();
  return [
    { ...first, flightNumber: "SIM101", ident: "SIM101", destIata: hub, scheduledDeparture: iso(dep - 210 * MIN), scheduledArrival: iso(dep - 120 * MIN) },
    { ...last, flightNumber: "SIM102", ident: "SIM102", originIata: hub, scheduledDeparture: iso(dep), scheduledArrival: last.scheduledArrival },
  ];
}

/** La simulación arranca 30 min antes de que se abra la ventana (estado AT_ORIGIN). */
export function simStartMs(scenario: SimScenario): number {
  const legs = simLegs(scenario);
  return toMs(legs[0].scheduledDeparture)! - (cfg.api.windowBeforeMin + 30) * MIN;
}

export function defaultSimClock(scenario: SimScenario = "directo"): SimClock {
  return {
    running: false,
    speed: 60,
    simAnchorMs: simStartMs(scenario),
    realAnchorMs: Date.now(),
    scenario,
    failEvery: 3,
    mockCalls: 0,
  };
}

export async function getSimClock(): Promise<SimClock> {
  return (await getSimClockRaw()) ?? defaultSimClock();
}

export function simNowMs(clock: SimClock, realNow = Date.now()): number {
  if (!clock.running) return clock.simAnchorMs;
  return clock.simAnchorMs + (realNow - clock.realAnchorMs) * clock.speed;
}

/** Reloj del canal: real en vivo, simulado en "sim". */
export async function channelClock(channel: Channel, realNow = Date.now()) {
  if (channel === "live") return { now: realNow, rate: 1, legs: cfg.legs, clock: null as SimClock | null };
  const clock = await getSimClock();
  return { now: simNowMs(clock, realNow), rate: clock.running ? clock.speed : 0, legs: simLegs(clock.scenario), clock };
}

export async function updateSimClock(fn: (c: SimClock, simNow: number, realNow: number) => SimClock) {
  const realNow = Date.now();
  const c = await getSimClock();
  const next = fn(c, simNowMs(c, realNow), realNow);
  await setSimClock(next);
  return next;
}
