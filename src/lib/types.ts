import type { PackageState } from "./config-types";
export type { PackageState } from "./config-types";

/** "live" = lo que ven los invitados. "sim" = ensayo del admin (nunca visible para invitados). */
export type Channel = "live" | "sim";

export type FlightStatus = "scheduled" | "active" | "landed" | "cancelled" | "diverted" | "unknown";

export interface FlightPosition {
  lat: number;
  lon: number;
  altitudeFt?: number;
  groundspeedKt?: number;
  heading?: number;
  at: string; // ISO UTC
  source: "provider" | "adsb" | "mock";
}

/** Datos de un tramo normalizados, sin importar de qué proveedor vengan. Horarios en ISO UTC. */
export interface NormalizedLeg {
  ident: string;
  status: FlightStatus;
  scheduledDeparture?: string;
  estimatedDeparture?: string;
  actualDeparture?: string;
  scheduledArrival?: string;
  estimatedArrival?: string;
  actualArrival?: string;
  origin?: string;
  destination?: string;
  divertedTo?: string;
  progressPercent?: number;
  position?: FlightPosition;
  provider: string;
  fetchedAt: string;
}

export interface FlightCache {
  legs: (NormalizedLeg | null)[];
  fetchedAt: string | null; // último refresco exitoso (reloj del canal)
  lastAttemptAt: string | null;
  lastError: { at: string; message: string; kind: string } | null;
  consecutiveFailures: number;
  nextAllowedAt: string | null; // backoff
  providerUsed: string | null;
  totalProviderCalls: number;
  totalRefreshes: number;
}

export interface RoadProgress {
  mode: "locality" | "gps";
  label: string; // "Pasando por X" / "cerca de X"
  minutesRemaining: number;
  at: string; // ISO
  lat?: number;
  lon?: number;
  source?: "config" | "osrm" | "straight";
  localityIndex?: number;
}

export interface TrackerControl {
  override: { state: PackageState; at: string } | null;
  message: { text: string; at: string } | null;
  etaOverride: string | null;
  road: RoadProgress | null;
  leftAirportAt: string | null;
  apiPaused: boolean;
  history: { state: PackageState; at: string }[];
}

export interface AppSettings {
  recuerdo: boolean;
  wallRevealed: boolean;
  quizOpen: boolean;
  bingoOpen: boolean;
  /** Los invitados nuevos esperan que el admin los apruebe antes de ver la info. */
  requireApproval: boolean;
  driveFolderUrl: string | null; // null = usar config
  quizQuestions: { q: string; options: string[]; correct: number }[] | null; // null = usar config
}

export type SimScenario = "directo" | "escala" | "fallas";

export interface SimClock {
  running: boolean;
  speed: number;
  simAnchorMs: number; // hora simulada en el ancla
  realAnchorMs: number; // hora real en el ancla
  scenario: SimScenario;
  failEvery: number; // escenario "fallas": falla 1 de cada N consultas
  mockCalls: number;
}

export type TimelineStatus = "done" | "current" | "upcoming";

export interface PublicLeg {
  flightNumber: string;
  origin: { iata: string; city: string; lat: number; lon: number };
  destination: { iata: string; city: string; lat: number; lon: number };
  status: FlightStatus;
  scheduledDeparture: string;
  departure: string; // mejor dato disponible
  departed: boolean;
  scheduledArrival: string;
  arrival: string;
  landed: boolean;
  position: (FlightPosition & { estimated?: boolean }) | null;
}

export interface PublicState {
  channel: Channel;
  now: string; // reloj del canal (simulado en "sim")
  clockRate: number; // velocidad del reloj (1 en vivo)
  state: PackageState;
  stateSource: "auto" | "manual" | "recuerdo";
  estimated: boolean;
  headline: string;
  detail: string;
  hype: string | null;
  issue: string | null;
  message: { text: string; at: string } | null;
  timeline: { state: PackageState; title: string; detail: string; status: TimelineStatus; at: string | null }[];
  legs: PublicLeg[];
  activeLeg: number;
  eta: { landing: string | null; venue: string | null };
  road: RoadProgress | null;
  roadRoute: { name: string; lat: number; lon: number; minutes: number }[];
  venue: { name: string; lat: number; lon: number };
  lastUpdate: { at: string | null; stale: boolean };
  trackingCode: string;
  recuerdo: boolean;
}
