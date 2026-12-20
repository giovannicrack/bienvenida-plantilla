// Arma el estado público del tracker (lo que leen los invitados vía /api/state).
// Sólo LEE el cache: nunca llama a la API de vuelos.

import { airport, baseVars, cfg, fill, roadRoute } from "../event";
import { getControl, getFlightCache, getSettings, patchControl } from "../db/kv";
import { greatCirclePoint } from "../geo";
import { channelClock } from "../sim";
import { toMs } from "../time";
import type { AppSettings, Channel, FlightCache, PackageState, PublicLeg, PublicState, TrackerControl } from "../types";
import type { ChannelCtx } from "../flight/refresh";
import { evalLegs, type LegEval } from "./legs";
import { autoState, effectiveState, statesFor, timelineEntries, timelineIndex, type AutoResult } from "./machine";
import { roadEtaMs } from "./road";

const MIN = 60_000;

export interface TrackerSnapshot {
  ctx: ChannelCtx;
  control: TrackerControl;
  settings: AppSettings;
  cache: FlightCache;
  evals: LegEval[];
  auto: AutoResult;
  state: PackageState;
  source: "auto" | "manual" | "recuerdo";
  landingMs: number;
  venueEtaMs: number | null;
}

/** ETA a la fiesta: manual > ruta > salida del aeropuerto > aterrizaje + salida + ruta. */
export function venueEta(control: TrackerControl, landingMs: number, routeMinutes: number): number {
  const manual = toMs(control.etaOverride);
  if (manual !== null) return manual;
  if (control.road) return roadEtaMs(control.road);
  const left = toMs(control.leftAirportAt);
  if (left !== null) return left + routeMinutes * MIN;
  return landingMs + (cfg.package.airportExitMinutes + routeMinutes) * MIN;
}

export async function snapshot(channel: Channel, ctxIn?: ChannelCtx): Promise<TrackerSnapshot> {
  const ctx = ctxIn ?? (await channelClock(channel));
  const [control, settings, cache] = await Promise.all([getControl(channel), getSettings(), getFlightCache(channel, ctx.legs.length)]);
  const evals = evalLegs(ctx.legs, cache.legs, ctx.now, cfg.api);
  const auto = autoState(evals, ctx.now, cfg.api);
  const route = roadRoute(ctx.legs);
  const landingMs = evals[evals.length - 1].arrMs;
  const venueEtaMs = venueEta(control, landingMs, route[0]?.minutesToDestination ?? 0);
  const recuerdo = channel === "live" && settings.recuerdo;
  const eff = effectiveState({ auto, control, recuerdo, now: ctx.now, venueEtaMs, nearbyMinutes: cfg.nearbyMinutes });
  return { ctx, control, settings, cache, evals, auto, state: eff.state, source: eff.source, landingMs, venueEtaMs };
}

function hypeFor(s: TrackerSnapshot): string | null {
  const h = cfg.texts.hype;
  const now = s.ctx.now;
  switch (s.state) {
    case "ARRIVED": return h.arrived;
    case "NEARBY": return h.nearby;
    case "ON_ROAD":
    case "LEFT_AIRPORT": return h.onRoad;
    case "LANDED": return h.landed;
    case "DEPARTED": return h.departed;
    case "AT_AIRPORT": return h.atAirport;
    case "IN_FLIGHT": {
      if (s.landingMs - now <= 2 * 60 * MIN) return h.twoHours;
      const e = s.evals[s.auto.legIndex];
      const p = (now - e.depMs) / Math.max(1, e.arrMs - e.depMs);
      if (s.ctx.legs.length === 1 && p >= 0.45 && p <= 0.6) return h.halfway;
      return null;
    }
    case "AT_ORIGIN": {
      const ms = s.evals[0].schedDepMs - now;
      if (ms <= 0) return null;
      if (ms < 24 * 60 * MIN) return h.tomorrow;
      return fill(h.daysLeft, { days: Math.ceil(ms / (24 * 60 * MIN)) });
    }
    default: return null;
  }
}

function publicLegs(s: TrackerSnapshot): PublicLeg[] {
  return s.ctx.legs.map((leg, i) => {
    const e = s.evals[i];
    const a = airport(leg.originIata);
    const b = airport(leg.destIata);
    const d = e.data;
    let position: PublicLeg["position"] = null;
    if (e.departed && !e.landed) {
      const fresh = d?.position && s.ctx.now - Date.parse(d.position.at) < 20 * MIN;
      if (fresh) position = d!.position!;
      else {
        const p = Math.min(1, Math.max(0, (s.ctx.now - e.depMs) / Math.max(1, e.arrMs - e.depMs)));
        const pt = greatCirclePoint(a, b, p);
        position = { ...pt, at: new Date(s.ctx.now).toISOString(), source: "mock", estimated: true };
      }
    }
    return {
      flightNumber: leg.flightNumber,
      origin: { iata: leg.originIata, city: a.city, lat: a.lat, lon: a.lon },
      destination: { iata: leg.destIata, city: b.city, lat: b.lat, lon: b.lon },
      status: d?.status ?? "scheduled",
      scheduledDeparture: new Date(e.schedDepMs).toISOString(),
      departure: new Date(e.depMs).toISOString(),
      departed: e.departed,
      scheduledArrival: new Date(e.schedArrMs).toISOString(),
      arrival: new Date(e.arrMs).toISOString(),
      landed: e.landed,
      position,
    };
  });
}

/** Guarda la primera vez que se alcanzó cada estado (para la línea de tiempo y el modo recuerdo). */
async function recordHistory(channel: Channel, s: TrackerSnapshot) {
  if (s.source === "recuerdo") return;
  if (s.control.history.some((h) => h.state === s.state)) return;
  const history = [...s.control.history, { state: s.state, at: new Date(s.ctx.now).toISOString() }];
  try {
    await patchControl(channel, { history });
    s.control.history = history;
  } catch {
    // no es crítico
  }
}

export async function buildPublicState(channel: Channel, ctxIn?: ChannelCtx): Promise<PublicState> {
  const s = await snapshot(channel, ctxIn);
  await recordHistory(channel, s);
  const now = s.ctx.now;
  const legs = s.ctx.legs;
  const route = roadRoute(legs);
  const connectionCity = airport(legs[s.auto.legIndex]?.originIata ?? legs[0].originIata).city;
  const roadMinutes = s.venueEtaMs !== null ? Math.max(0, Math.round((s.venueEtaMs - now) / MIN)) : undefined;
  const vars = {
    ...baseVars(),
    city: connectionCity,
    locality: s.control.road?.label ?? route[0]?.name,
    minutes: roadMinutes,
  };
  const texts = cfg.texts.states;
  const entries = timelineEntries(legs.length).filter((e) => statesFor(legs.length).includes(e.state));
  const currentIdx = timelineIndex(entries, s.state, s.auto.legIndex);
  const historyAt = (st: PackageState) => s.control.history.find((h) => h.state === st)?.at ?? null;

  const timeline = entries.map((e, i) => {
    const legCity = e.leg !== null ? airport(legs[e.leg]?.originIata).city : connectionCity;
    const t = texts[e.state];
    const title =
      e.state === "IN_FLIGHT" && legs.length > 1 ? `${t.title} · tramo ${(e.leg ?? 0) + 1}` : fill(t.title, { ...vars, city: legCity });
    return {
      state: e.state,
      title,
      detail: fill(t.detail, { ...vars, city: legCity }),
      status: (i < currentIdx ? "done" : i === currentIdx ? "current" : "upcoming") as "done" | "current" | "upcoming",
      at: i <= currentIdx ? historyAt(e.state) : null,
    };
  });

  let issue: string | null = null;
  if (s.source === "auto" && s.auto.issue) issue = cfg.texts.flightIssue[s.auto.issue];

  const fetchedMs = toMs(s.cache.fetchedAt);
  const inFlightPart = ["AT_AIRPORT", "DEPARTED", "IN_FLIGHT", "CONNECTION"].includes(s.state);
  const stale = channel === "live" && inFlightPart && s.source === "auto" && (fetchedMs === null || now - fetchedMs > 12 * MIN);

  return {
    channel,
    now: new Date(now).toISOString(),
    clockRate: s.ctx.rate,
    state: s.state,
    stateSource: s.source,
    estimated: s.source === "auto" && s.auto.estimated,
    headline: fill(texts[s.state].title, vars),
    detail: fill(texts[s.state].detail, vars),
    hype: hypeFor(s),
    issue,
    message: s.control.message,
    timeline,
    legs: publicLegs(s),
    activeLeg: s.auto.legIndex,
    eta: {
      landing: new Date(s.landingMs).toISOString(),
      venue: s.state === "ARRIVED" ? historyAt("ARRIVED") : s.venueEtaMs !== null ? new Date(s.venueEtaMs).toISOString() : null,
    },
    road: s.control.road,
    roadRoute: route.map((r) => ({ name: r.name, lat: r.lat, lon: r.lon, minutes: r.minutesToDestination })),
    venue: { name: cfg.event.venueName, lat: cfg.event.coords.lat, lon: cfg.event.coords.lon },
    lastUpdate: { at: s.cache.fetchedAt, stale },
    trackingCode: cfg.package.trackingCode,
    recuerdo: s.source === "recuerdo",
  };
}
