// Tipos de la configuración del evento (config/event.ts).

export type PackageState =
  | "AT_ORIGIN"
  | "AT_AIRPORT"
  | "DEPARTED"
  | "IN_FLIGHT"
  | "CONNECTION"
  | "LANDED"
  | "LEFT_AIRPORT"
  | "ON_ROAD"
  | "NEARBY"
  | "ARRIVED";

export interface LegConfig {
  flightNumber: string;
  ident: string;
  airline?: string;
  date: string;
  originIata: string;
  destIata: string;
  scheduledDeparture: string;
  scheduledArrival: string;
  /** Escalas técnicas (IATA). Con escala, el proveedor puede informar sólo el último tramo (p. ej. LPA → EZE). */
  stops?: string[];
}

export interface AirportInfo {
  name: string;
  city: string;
  lat: number;
  lon: number;
  tz: string;
}

export interface RoutePoint {
  name: string;
  lat: number;
  lon: number;
  minutesToDestination: number;
}

export interface QuizQuestion {
  q: string;
  options: string[];
  correct: number;
}

export interface PredictionOption {
  id: string;
  label: string;
}

export interface PredictionConfig {
  id: string;
  question: string;
  options: PredictionOption[];
  points: number;
}

export type ProviderName = "aeroapi" | "airlabs" | "mock";

export interface ApiConfig {
  provider: ProviderName;
  fallbackProvider: ProviderName | null;
  positionProvider: "adsblol" | null;
  dailyCap: number;
  monthlyCap: number;
  providerTestDailyCap: number;
  intervals: { inFlightSec: number; groundSec: number; connectionSec: number };
  windowBeforeMin: number;
  windowAfterMin: number;
  afterLandedMarginMin: number;
  maxWindowExtensionMin: number;
  requestTimeoutMs: number;
  scheduleFallback: boolean;
  departedStateMinutes: number;
}

export interface StateText {
  title: string;
  detail: string;
}

export interface EventConfig {
  guestOfHonor: { name: string; fullName: string; photoUrl: string; photoAlt: string };
  event: {
    date: string;
    weekdayLabel: string;
    startTime: string;
    /** Si no es vacío, la hora se muestra como aproximada: "19:30 h (hora estimada)". */
    timeNote: string;
    endTime: string;
    timezone: string;
    venueName: string;
    address: string;
    city: string;
    notes: string;
    mapsUrl: string;
    coords: { lat: number; lon: number };
    arrivalLabel: string;
  };
  package: {
    originCity: string;
    originCountry: string;
    destinationCity: string;
    trackingCode: string;
    contents: string;
    airportExitMinutes: number;
  };
  legs: LegConfig[];
  airports: Record<string, AirportInfo>;
  route: Record<string, RoutePoint[]>;
  roadAverageKmh: number;
  nearbyMinutes: number;
  driveFolderUrl: string;
  api: ApiConfig;
  /** enabled: false → el quiz no aparece en ningún lado (menú, inicio, ranking, panel) y su API responde 404. */
  quiz: { enabled: boolean; title: string; secondsPerQuestion: number; questions: QuizQuestion[] };
  predictions: PredictionConfig[];
  wall: { hiddenUntilReveal: boolean; showCountWhileHidden: boolean; maxLength: number; allowPhoto: boolean };
  bingo: BingoConfig;
  texts: {
    siteTitle: string;
    surpriseTitle: string;
    surpriseDescription: string;
    /** Nombre de la app instalada en el celu (genérico: no spoilea). */
    appName: string;
    appShortName: string;
    inviteHeadline: string;
    inviteSubline: string;
    states: Record<PackageState, StateText>;
    flightIssue: { cancelled: string; diverted: string; delayed: string };
    hype: {
      daysLeft: string;
      tomorrow: string;
      atAirport: string;
      departed: string;
      halfway: string;
      twoHours: string;
      landed: string;
      onRoad: string;
      nearby: string;
      arrived: string;
    };
  };
  theme: { paper: string; ink: string; celeste: string; sol: string; sello: string };
  surpriseMode: boolean;
}

/** expr = expresión de España · vocab = cosa que allá se dice distinto · cat = catalanismo de Barcelona */
export type BingoKind = "expr" | "vocab" | "cat";

export interface BingoWord {
  id: string;
  word: string;
  /** Traducción al argentino, chiquita debajo de la palabra. */
  meaning: string;
  kind: BingoKind;
}

export interface BingoConfig {
  title: string;
  subtitle: string;
  /** Cartón de filas × columnas (2×3 = 6 casillas). Línea = una fila completa
   *  (si es cuadrado, también columnas y diagonales). */
  rows: number;
  cols: number;
  /** Cuántas casillas de cada tipo lleva cada cartón (suman rows×cols): todos los cartones igual de difíciles. */
  quota: Record<BingoKind, number>;
  points: { line: number; full: number };
  words: BingoWord[];
}
