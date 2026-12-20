// Acceso a la configuración + helpers derivados (tramos, aeropuertos, textos).

import { eventConfig } from "@config/event";
import type { AirportInfo, LegConfig, ProviderName, RoutePoint } from "./config-types";
import { hasHonoreePhoto } from "./photo";

export const cfg = eventConfig;

export function airport(iata: string): AirportInfo {
  return (
    cfg.airports[iata] ?? { name: iata, city: iata, lat: cfg.event.coords.lat, lon: cfg.event.coords.lon, tz: "UTC" }
  );
}

export function finalAirport(legs: LegConfig[] = cfg.legs): string {
  return legs[legs.length - 1]?.destIata ?? "EZE";
}

/** Localidades del tramo por ruta según el aeropuerto de llegada. */
export function roadRoute(legs: LegConfig[] = cfg.legs): RoutePoint[] {
  const iata = finalAirport(legs);
  const list = cfg.route[iata];
  if (list?.length) return list;
  const a = airport(iata);
  return [{ name: a.name, lat: a.lat, lon: a.lon, minutesToDestination: 60 }];
}

export function activeProvider(): ProviderName {
  const env = process.env.FLIGHT_PROVIDER as ProviderName | undefined;
  return env && ["aeroapi", "airlabs", "mock"].includes(env) ? env : cfg.api.provider;
}

/** Reemplaza {clave} en un texto. */
export function fill(text: string, vars: Record<string, string | number | undefined>): string {
  return text.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? String(vars[k]) : m));
}

export const baseVars = () => ({
  name: cfg.guestOfHonor.name,
  origin: cfg.package.originCity,
  destination: cfg.package.destinationCity,
});

/** Lista de datos que siguen con el valor de ejemplo (se muestra en el admin). */
export function pendingConfig(): string[] {
  const out: string[] = [];
  if (cfg.guestOfHonor.name === "Sofi") out.push("Nombre de la homenajeada (config/event.ts → guestOfHonor.name)");
  if (!hasHonoreePhoto()) out.push("Foto de la homenajeada (archivo private/homenajeada.jpg)");
  if (cfg.event.venueName.includes("a confirmar")) out.push("Nombre del lugar (event.venueName)");
  if (cfg.event.address.includes("a confirmar")) out.push("Dirección (event.address)");
  if (!cfg.event.mapsUrl) out.push("Link de Google Maps (event.mapsUrl)");
  if (cfg.event.coords.lat === -34.6037 && cfg.event.coords.lon === -58.3816)
    out.push("Coordenadas del lugar (event.coords) — hoy apuntan al Obelisco, de ejemplo");
  if (!cfg.driveFolderUrl) out.push("Carpeta de Google Drive (driveFolderUrl o desde Actividades)");
  if (cfg.quiz.enabled && cfg.quiz.questions[0]?.q.includes("vale")) out.push("Preguntas del quiz (son de ejemplo)");
  return out;
}
