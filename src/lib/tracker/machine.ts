// Máquina de estados explícita del "paquete".
//  - Estados automáticos 1→5: se derivan de los datos del vuelo + la hora.
//  - Estados manuales 6→9: los marca el admin.
//  - El admin puede forzar cualquier estado (adelante o atrás) y volver a automático.

import type { ApiConfig, PackageState } from "../config-types";
import type { TrackerControl } from "../types";
import { activeLegIndex, type LegEval } from "./legs";

export const STATE_ORDER: PackageState[] = [
  "AT_ORIGIN",
  "AT_AIRPORT",
  "DEPARTED",
  "IN_FLIGHT",
  "CONNECTION",
  "LANDED",
  "LEFT_AIRPORT",
  "ON_ROAD",
  "NEARBY",
  "ARRIVED",
];

export const MANUAL_STATES: PackageState[] = ["LEFT_AIRPORT", "ON_ROAD", "NEARBY", "ARRIVED"];

const MIN = 60_000;

export interface AutoResult {
  state: PackageState;
  legIndex: number;
  estimated: boolean;
  issue: LegEval["issue"];
}

/** Estado automático a partir de la evaluación de tramos. */
export function autoState(evals: LegEval[], now: number, api: Pick<ApiConfig, "windowBeforeMin" | "departedStateMinutes">): AutoResult {
  const legIndex = activeLegIndex(evals);
  const e = evals[legIndex];
  const issue = evals.find((x) => x.issue === "cancelled" || x.issue === "diverted")?.issue ?? e.issue;

  if (evals.every((x) => x.landed)) {
    return { state: "LANDED", legIndex: evals.length - 1, estimated: evals[evals.length - 1].estimated, issue };
  }
  if (e.departed) {
    const justLeft = legIndex === 0 && now - e.depMs < api.departedStateMinutes * MIN;
    return { state: justLeft ? "DEPARTED" : "IN_FLIGHT", legIndex, estimated: e.estimated, issue };
  }
  if (legIndex > 0) return { state: "CONNECTION", legIndex, estimated: evals[legIndex - 1].estimated, issue };
  if (now >= e.schedDepMs - api.windowBeforeMin * MIN) return { state: "AT_AIRPORT", legIndex, estimated: false, issue };
  return { state: "AT_ORIGIN", legIndex, estimated: false, issue };
}

/** Estado que se muestra: recuerdo > manual > automático. ON_ROAD pasa solo a NEARBY cerca de la llegada. */
export function effectiveState(opts: {
  auto: AutoResult;
  control: Pick<TrackerControl, "override">;
  recuerdo: boolean;
  now: number;
  venueEtaMs: number | null;
  nearbyMinutes: number;
}): { state: PackageState; source: "auto" | "manual" | "recuerdo" } {
  if (opts.recuerdo) return { state: "ARRIVED", source: "recuerdo" };
  const o = opts.control.override;
  if (o) {
    let state = o.state;
    if (state === "ON_ROAD" && opts.venueEtaMs !== null && opts.venueEtaMs - opts.now <= opts.nearbyMinutes * MIN) state = "NEARBY";
    return { state, source: "manual" };
  }
  return { state: opts.auto.state, source: "auto" };
}

/** Estados aplicables (sin CONNECTION si el vuelo es directo). */
export function statesFor(legCount: number): PackageState[] {
  return legCount > 1 ? STATE_ORDER : STATE_ORDER.filter((s) => s !== "CONNECTION");
}

/** Siguiente / anterior estado para los botones del admin. */
export function stepState(current: PackageState, dir: 1 | -1, legCount: number): PackageState {
  const list = statesFor(legCount);
  const i = Math.max(0, list.indexOf(current));
  return list[Math.min(list.length - 1, Math.max(0, i + dir))];
}

export interface TimelineEntry {
  key: string;
  state: PackageState;
  leg: number | null;
}

/** Entradas de la línea de tiempo. Con escalas: un "En tránsito" por tramo y una "Conexión" entre tramos. */
export function timelineEntries(legCount: number): TimelineEntry[] {
  const out: TimelineEntry[] = [
    { key: "AT_ORIGIN", state: "AT_ORIGIN", leg: null },
    { key: "AT_AIRPORT", state: "AT_AIRPORT", leg: null },
    { key: "DEPARTED", state: "DEPARTED", leg: null },
  ];
  for (let k = 0; k < legCount; k++) {
    out.push({ key: `IN_FLIGHT:${k}`, state: "IN_FLIGHT", leg: k });
    if (k < legCount - 1) out.push({ key: `CONNECTION:${k + 1}`, state: "CONNECTION", leg: k + 1 });
  }
  for (const s of ["LANDED", "LEFT_AIRPORT", "ON_ROAD", "NEARBY", "ARRIVED"] as PackageState[]) out.push({ key: s, state: s, leg: null });
  return out;
}

/** Posición actual dentro de la línea de tiempo. */
export function timelineIndex(entries: TimelineEntry[], state: PackageState, legIndex: number): number {
  if (state === "IN_FLIGHT" || state === "CONNECTION") {
    const i = entries.findIndex((e) => e.state === state && e.leg === legIndex);
    if (i !== -1) return i;
  }
  const i = entries.findIndex((e) => e.state === state);
  return i === -1 ? 0 : i;
}
