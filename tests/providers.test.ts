import { describe, expect, it } from "vitest";
import { normalizeAero, pickAeroFlight, aeroApiProvider, type AeroFlight } from "@/lib/flight/providers/aeroapi";
import { normalizeAirLabs } from "@/lib/flight/providers/airlabs";
import { normalizeAdsb } from "@/lib/flight/providers/adsblol";
import { sanitizeLeg } from "@/lib/flight/refresh";
import { evalLeg } from "@/lib/tracker/legs";
import { ProviderError, type ProviderContext } from "@/lib/flight/provider";
import { arDayKey, formatTime, normalizeIso, formatDayShort } from "@/lib/time";
import type { LegConfig } from "@/lib/config-types";

const leg: LegConfig = {
  flightNumber: "XY1234", ident: "XYZ1234", date: "2027-03-11", originIata: "BCN", destIata: "EZE",
  scheduledDeparture: "2027-03-11T01:30:00+01:00", scheduledArrival: "2027-03-11T10:15:00-03:00",
};
const FETCHED = "2027-03-11T05:00:00.000Z";

// Forma documentada de AeroAPI v4 GET /flights/{ident}
const aeroInFlight: AeroFlight = {
  ident: "XYZ1234", fa_flight_id: "XYZ1234-1763000000-schedule-0001",
  cancelled: false, diverted: false, status: "En Route / On Time",
  origin: { code: "LEBL", code_iata: "BCN", code_icao: "LEBL" },
  destination: { code: "SAEZ", code_iata: "EZE", code_icao: "SAEZ" },
  scheduled_out: "2027-03-11T00:30:00Z", estimated_out: "2027-03-11T00:45:00Z", actual_out: "2027-03-11T00:47:00Z",
  scheduled_off: "2027-03-11T00:45:00Z", estimated_off: "2027-03-11T01:02:00Z", actual_off: "2027-03-11T01:04:00Z",
  scheduled_on: "2027-03-11T13:05:00Z", estimated_on: "2027-03-11T13:20:00Z", actual_on: null,
  scheduled_in: "2027-03-11T13:15:00Z", estimated_in: "2027-03-11T13:30:00Z", actual_in: null,
  progress_percent: 31,
};

describe("AeroAPI: normalización", () => {
  it("vuelo en curso: usa despegue real (off) y aterrizaje estimado (on), todo en UTC", () => {
    const n = normalizeAero(aeroInFlight, leg, FETCHED);
    expect(n.status).toBe("active");
    expect(n.actualDeparture).toBe("2027-03-11T01:04:00.000Z");
    expect(n.estimatedArrival).toBe("2027-03-11T13:20:00.000Z");
    expect(n.origin).toBe("BCN");
    expect(n.progressPercent).toBe(31);
  });
  it("aterrizado / cancelado / desviado", () => {
    expect(normalizeAero({ ...aeroInFlight, actual_on: "2027-03-11T13:18:00Z" }, leg, FETCHED).status).toBe("landed");
    expect(normalizeAero({ ...aeroInFlight, cancelled: true, actual_off: null, actual_out: null }, leg, FETCHED).status).toBe("cancelled");
    const d = normalizeAero({ ...aeroInFlight, diverted: true, destination: { code: "SUMU", code_iata: "MVD" } }, leg, FETCHED);
    expect(d.status).toBe("diverted");
    expect(d.divertedTo).toBe("MVD");
  });
  it("todavía en tierra: sólo programado/estimado", () => {
    const n = normalizeAero({ ...aeroInFlight, actual_out: null, actual_off: null, progress_percent: 0 }, leg, FETCHED);
    expect(n.status).toBe("scheduled");
    expect(n.actualDeparture).toBeUndefined();
  });
  it("elige el vuelo de la fecha correcta entre varios días", () => {
    const yesterday = { ...aeroInFlight, scheduled_out: "2027-03-10T00:30:00Z", actual_on: "2027-03-10T13:00:00Z" };
    const tomorrow = { ...aeroInFlight, scheduled_out: "2027-03-12T00:30:00Z" };
    expect(pickAeroFlight([yesterday, aeroInFlight, tomorrow], leg)).toBe(aeroInFlight);
    expect(pickAeroFlight([{ ...aeroInFlight, scheduled_out: "2027-03-17T00:30:00Z", scheduled_off: null }], leg)).toBeUndefined();
  });
  it("fetchLeg: reserva cupo antes de consultar y maneja errores HTTP / vacío / timeout", async () => {
    process.env.AEROAPI_KEY = "test";
    const ctx = (fetchImpl: typeof fetch, reserve = async () => true): ProviderContext => ({
      now: Date.parse(FETCHED), legIndex: 0, signal: AbortSignal.timeout(2000), reserve, fetchImpl,
    });
    const ok = (body: unknown, status = 200) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
    expect((await aeroApiProvider.fetchLeg(leg, ctx(ok({ flights: [aeroInFlight] })))).status).toBe("active");
    await expect(aeroApiProvider.fetchLeg(leg, ctx(ok({ flights: [] })))).rejects.toMatchObject({ kind: "empty" });
    await expect(aeroApiProvider.fetchLeg(leg, ctx(ok({ title: "err" }, 500)))).rejects.toMatchObject({ kind: "http" });
    await expect(aeroApiProvider.fetchLeg(leg, ctx(ok({}, 401)))).rejects.toMatchObject({ kind: "auth" });
    await expect(aeroApiProvider.fetchLeg(leg, ctx(ok({ weird: true })))).rejects.toMatchObject({ kind: "invalid" });
    const broken = (async () => new Response("<html>", { status: 200 })) as unknown as typeof fetch;
    await expect(aeroApiProvider.fetchLeg(leg, ctx(broken))).rejects.toMatchObject({ kind: "invalid" });
    const hang = ((_u: string, init: RequestInit) =>
      new Promise((_r, rej) => init.signal?.addEventListener("abort", () => rej(Object.assign(new Error("aborted"), { name: "AbortError" }))))) as unknown as typeof fetch;
    await expect(
      aeroApiProvider.fetchLeg(leg, { ...ctx(hang), signal: AbortSignal.timeout(50) }),
    ).rejects.toMatchObject({ kind: "timeout" });
    // sin cupo: ni siquiera llama
    let called = false;
    const spy = (async () => { called = true; return new Response("{}"); }) as unknown as typeof fetch;
    await expect(aeroApiProvider.fetchLeg(leg, ctx(spy, async () => false))).rejects.toMatchObject({ kind: "quota" });
    expect(called).toBe(false);
    delete process.env.AEROAPI_KEY;
  });
});

describe("AirLabs: normalización", () => {
  it("en ruta con posición (metros y km/h → pies y nudos)", () => {
    const n = normalizeAirLabs(
      {
        flight_icao: "XYZ1234", dep_iata: "BCN", arr_iata: "EZE", status: "en-route",
        dep_time_utc: "2027-03-11 00:30", dep_actual_utc: "2027-03-11 01:02",
        arr_time_utc: "2027-03-11 13:15", arr_estimated_utc: "2027-03-11 13:22",
        lat: 10.5, lng: -25.2, alt: 11000, speed: 900, dir: 215, updated: 1763526000,
      },
      leg,
      FETCHED,
    );
    expect(n.status).toBe("active");
    expect(n.actualDeparture).toBe("2027-03-11T01:02:00.000Z");
    expect(n.estimatedArrival).toBe("2027-03-11T13:22:00.000Z");
    expect(n.position?.altitudeFt).toBe(36089);
    expect(n.position?.groundspeedKt).toBe(486);
  });
  it("estados raros → unknown; cancelado; aterrizado", () => {
    expect(normalizeAirLabs({ status: "???" }, leg, FETCHED).status).toBe("unknown");
    expect(normalizeAirLabs({ status: "cancelled" }, leg, FETCHED).status).toBe("cancelled");
    expect(normalizeAirLabs({ status: "landed", arr_actual_utc: "2027-03-11 13:20" }, leg, FETCHED).status).toBe("landed");
  });
});

describe("AirLabs: consulta", () => {
  it("si no conoce el ICAO, reintenta por IATA; y descarta el vuelo de otro día", async () => {
    process.env.AIRLABS_KEY = "test";
    const { airLabsProvider } = await import("@/lib/flight/providers/airlabs");
    const urls: string[] = [];
    let reserved = 0;
    const fetchImpl = (async (u: string) => {
      urls.push(u);
      if (u.includes("flight_icao")) return new Response(JSON.stringify({ response: {} }));
      return new Response(JSON.stringify({ response: { flight_iata: "XY1234", dep_iata: "BCN", arr_iata: "EZE", status: "scheduled", dep_time_utc: "2027-03-11 00:30", arr_time_utc: "2027-03-11 13:15" } }));
    }) as unknown as typeof fetch;
    const ctx = { now: Date.parse(FETCHED), legIndex: 0, signal: AbortSignal.timeout(2000), reserve: async (n: number) => ((reserved += n), true), fetchImpl };
    const n = await airLabsProvider.fetchLeg(leg, ctx);
    expect(n.status).toBe("scheduled");
    expect(urls).toHaveLength(2);
    expect(urls[1]).toContain("flight_iata=XY1234");
    expect(reserved).toBe(2); // cada consulta descuenta cupo
    const otherDay = (async () => new Response(JSON.stringify({ response: { flight_icao: "XYZ1234", dep_time_utc: "2027-03-17 00:30", status: "scheduled" } }))) as unknown as typeof fetch;
    await expect(airLabsProvider.fetchLeg(leg, { ...ctx, fetchImpl: otherDay })).rejects.toMatchObject({ kind: "empty" });
    const badKey = (async () => new Response(JSON.stringify({ error: { code: "wrong_api_key", message: "API Key is wrong" } }))) as unknown as typeof fetch;
    await expect(airLabsProvider.fetchLeg(leg, { ...ctx, fetchImpl: badKey })).rejects.toMatchObject({ kind: "auth" });
    delete process.env.AIRLABS_KEY;
  });
});

describe("ADSB.lol: posición", () => {
  it("toma el avión por callsign y calcula la hora de la posición", () => {
    const p = normalizeAdsb({ now: 1763530000000, ac: [{ flight: "XYZ1234 ", lat: -20.1, lon: -40.2, alt_baro: 37000, gs: 470, track: 220, seen_pos: 4 }] }, "XYZ1234", 0);
    expect(p).toMatchObject({ lat: -20.1, lon: -40.2, altitudeFt: 37000, source: "adsb" });
    expect(p?.at).toBe(new Date(1763530000000 - 4000).toISOString());
  });
  it("respuesta vacía o con coordenadas inválidas → null", () => {
    expect(normalizeAdsb({ ac: [] }, "X", 0)).toBeNull();
    expect(normalizeAdsb({ ac: [{ lat: 0, lon: 0 }] }, "X", 0)).toBeNull();
    expect(normalizeAdsb(null, "X", 0)).toBeNull();
  });
});

describe("sanitizeLeg: datos raros", () => {
  const base = normalizeAero(aeroInFlight, leg, FETCHED);
  const now = Date.parse(FETCHED);
  it("descarta posición absurda (lejos de la ruta) pero conserva el resto", () => {
    const n = sanitizeLeg({ ...base, position: { lat: 60, lon: 100, at: FETCHED, source: "provider" } }, leg, now);
    expect(n.position).toBeUndefined();
    expect(n.status).toBe("active");
  });
  it("llegada estimada anterior a la salida → se ignora", () => {
    expect(sanitizeLeg({ ...base, estimatedArrival: "2027-03-10T10:00:00Z" }, leg, now).estimatedArrival).toBeUndefined();
  });
  it("otro origen o un vuelo viejo ya aterrizado → error 'invalid'", () => {
    expect(() => sanitizeLeg({ ...base, origin: "MAD" }, leg, now)).toThrow(ProviderError);
    // Una escala técnica configurada sí es nuestro vuelo (si va a nuestro destino).
    const conEscala = { ...leg, stops: ["LPA"] };
    expect(sanitizeLeg({ ...base, origin: "LPA", destination: "EZE" }, conEscala, now).origin).toBe("LPA");
    expect(() => sanitizeLeg({ ...base, origin: "LPA", destination: "MAD" }, conEscala, now)).toThrow(ProviderError);
    expect(() => sanitizeLeg({ ...base, status: "landed" }, leg, Date.parse("2027-03-10T10:00:00Z"))).toThrow(/otra fecha/);
  });
});

describe("zonas horarias", () => {
  it("UTC → hora argentina (UTC−3), con cambio de fecha", () => {
    // 01:30 en Barcelona del 19 = 00:30 UTC del 19 = 21:30 del 18 en Argentina
    expect(formatTime("2027-03-11T01:30:00+01:00")).toBe("21:30");
    expect(arDayKey(Date.parse("2027-03-11T00:30:00Z"))).toBe("2027-03-10");
    expect(formatDayShort("2027-03-11T00:30:00Z")).toMatch(/10/);
    expect(formatTime("2027-03-11T13:15:00Z")).toBe("10:15");
  });
  it("normalizeIso acepta ISO con zona, 'YYYY-MM-DD HH:mm' (UTC) y epoch", () => {
    expect(normalizeIso("2027-03-11T10:15:00-03:00")).toBe("2027-03-11T13:15:00.000Z");
    expect(normalizeIso("2027-03-11 13:15")).toBe("2027-03-11T13:15:00.000Z");
    expect(normalizeIso(Date.parse("2027-03-11T13:15:00Z") / 1000)).toBe("2027-03-11T13:15:00.000Z");
    expect(normalizeIso(Date.parse("2027-03-11T13:15:00Z"))).toBe("2027-03-11T13:15:00.000Z");
    expect(normalizeIso("basura")).toBeUndefined();
    expect(normalizeIso(null)).toBeUndefined();
  });
});

describe("AirLabs con escala técnica (ejemplo: BCN → LPA → EZE)", () => {
  const conEscala: LegConfig = {
    ...leg,
    scheduledDeparture: "2027-03-11T00:30:00+01:00",
    scheduledArrival: "2027-03-11T10:10:00-03:00",
    stops: ["LPA"],
  };
  const now = Date.parse("2027-03-11T09:39:00Z");
  const real = {
    flight_icao: "XYZ1234", flight_iata: "XY1234", status: "en-route",
    dep_iata: "LPA", dep_time_utc: "2027-03-11 03:20", dep_estimated_utc: "2027-03-11 04:15", dep_actual_utc: "2027-03-11 04:15",
    arr_iata: "EZE", arr_time_utc: "2027-03-11 14:20",
    lat: -6.477805, lng: -33.93697, alt: 10992, speed: 831, dir: 215, updated: Math.floor(now / 1000) - 60,
  };
  const fetched = new Date(now).toISOString();

  it("se acepta, conserva la posición real y estima la llegada con la velocidad", () => {
    const n = sanitizeLeg(normalizeAirLabs(real, conEscala, fetched), conEscala, now);
    expect(n.position?.source).toBe("provider");
    const eta = Date.parse(n.estimatedArrival!);
    expect(eta).toBeGreaterThan(Date.parse("2027-03-11T14:00:00Z"));
    expect(eta).toBeLessThan(Date.parse("2027-03-11T15:30:00Z"));
    const e = evalLeg(conEscala, n, now, { scheduleFallback: true });
    expect(e.departed).toBe(true);
    expect(e.landed).toBe(false);
    expect(e.arrMs).toBe(eta);
  });

  it("sin posición, la llegada sale de la duración del tramo LPA → EZE (no de la de BCN → EZE)", () => {
    const n = sanitizeLeg(normalizeAirLabs({ ...real, lat: undefined, lng: undefined }, conEscala, fetched), conEscala, now);
    expect(evalLeg(conEscala, n, now, { scheduleFallback: true }).arrMs).toBe(Date.parse("2027-03-11T15:15:00Z"));
  });
});
