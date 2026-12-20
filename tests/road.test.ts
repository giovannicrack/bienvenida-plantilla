import { describe, expect, it } from "vitest";
import { cfg, roadRoute } from "@/lib/event";
import { gpsProgress, localityProgress, nearestPlace, osrmMinutes, roadEtaMs, straightLineMinutes } from "@/lib/tracker/road";
import { venueEta } from "@/lib/tracker/state";
import { defaultControl } from "@/lib/db/kv";

const route = roadRoute(cfg.legs);
const venue = { name: "Fiesta", ...cfg.event.coords };
const NOW = Date.parse("2027-03-11T14:00:00Z");

describe("tramo por ruta", () => {
  it("la ruta por defecto sale de Ezeiza y los minutos bajan hacia el destino", () => {
    expect(route[0].name).toMatch(/Ezeiza/);
    for (let i = 1; i < route.length; i++) expect(route[i].minutesToDestination).toBeLessThan(route[i - 1].minutesToDestination);
  });

  it("localidad → minutos restantes y hora estimada de llegada", () => {
    const i = route.findIndex((r) => r.name === "Perito Moreno");
    const p = localityProgress(route, i, NOW);
    expect(p.label).toBe("Perito Moreno");
    expect(p.minutesRemaining).toBe(25);
    expect(roadEtaMs(p)).toBe(NOW + 25 * 60_000);
  });

  it("línea recta ÷ velocidad promedio (fallback)", () => {
    const from = { lat: -34.633, lon: -58.47 }; // Perito Moreno
    const m = straightLineMinutes(from, venue, 85);
    expect(m).toBeGreaterThan(3);
    expect(m).toBeLessThan(20);
  });

  it("OSRM ok → usa su duración; OSRM caído → fallback en línea recta", async () => {
    const osrmOk = (async () => new Response(JSON.stringify({ code: "Ok", routes: [{ duration: 5400 }] }))) as unknown as typeof fetch;
    const osrmDown = (async () => new Response("nope", { status: 503 })) as unknown as typeof fetch;
    const throws = (async () => { throw new Error("offline"); }) as unknown as typeof fetch;
    expect(await osrmMinutes({ lat: -34.63, lon: -58.47 }, venue, osrmOk)).toBe(90);
    expect(await osrmMinutes({ lat: -34.63, lon: -58.47 }, venue, osrmDown)).toBeNull();
    expect(await osrmMinutes({ lat: -34.63, lon: -58.47 }, venue, throws)).toBeNull();

    const a = await gpsProgress({ position: { lat: -34.63, lon: -58.47 }, venue, route, avgKmh: 85, now: NOW, fetchImpl: osrmOk });
    expect(a).toMatchObject({ mode: "gps", minutesRemaining: 90, source: "osrm", label: "Perito Moreno" });
    const b = await gpsProgress({ position: { lat: -34.63, lon: -58.47 }, venue, route, avgKmh: 85, now: NOW, fetchImpl: throws });
    expect(b.source).toBe("straight");
    expect(b.minutesRemaining).toBeGreaterThan(3);
  });

  it("ubicación lejos de toda localidad → 'N km de X'", () => {
    const { place, km } = nearestPlace(route, venue, { lat: -34.0, lon: -59.4 });
    expect(km).toBeGreaterThan(15);
    expect(place.name).toBeTruthy();
  });

  it("ETA a la fiesta: manual > ruta > salida del aeropuerto > aterrizaje + salida + ruta", () => {
    const landing = Date.parse("2027-03-11T13:15:00Z");
    const c = defaultControl();
    const routeMin = route[0].minutesToDestination;
    expect(venueEta(c, landing, routeMin)).toBe(landing + (cfg.package.airportExitMinutes + routeMin) * 60_000);
    const left = { ...c, leftAirportAt: new Date(NOW).toISOString() };
    expect(venueEta(left, landing, routeMin)).toBe(NOW + routeMin * 60_000);
    const road = { ...left, road: localityProgress(route, 5, NOW) };
    expect(venueEta(road, landing, routeMin)).toBe(NOW + route[5].minutesToDestination * 60_000);
    const manual = { ...road, etaOverride: "2027-03-11T20:00:00.000Z" };
    expect(venueEta(manual, landing, routeMin)).toBe(Date.parse("2027-03-11T20:00:00Z"));
  });
});
