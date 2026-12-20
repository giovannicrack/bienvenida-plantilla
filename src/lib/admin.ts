// Panel admin: vista general (salud + control) y acciones.

import { z } from "zod";
import { activeProvider, cfg, pendingConfig, roadRoute } from "./event";
import { getDb } from "./db";
import { getControl, getFlightCache, getSettings, patchControl, patchSettings, setFlightCache, defaultControl, defaultFlightCache, kvGet, kvSet } from "./db/kv";
import { computeIntervalSec, flightPhase, guard, remainingCalls, reserveTestQuota, usage } from "./flight/budget";
import { maybeRefresh, providerChain, providerRegistry, sanitizeLeg } from "./flight/refresh";
import { ProviderError } from "./flight/provider";
import { channelClock, defaultSimClock, simLegs, simStartMs, updateSimClock } from "./sim";
import { buildPublicState } from "./tracker/state";
import { gpsProgress, localityProgress } from "./tracker/road";
import { stepState, statesFor } from "./tracker/machine";
import { adminPrediction, quizReset, wallAdmin, wallState, listPredictions, ranking } from "./activities";
import { approveAllPending, deleteGuest, listGuests, setGuestStatus } from "./guests";
import { paraEllaKey } from "./auth";
import { bingoReset, bingoWinners } from "./bingo";
import { HttpError, cleanText } from "./http";
import type { Channel, PackageState } from "./types";
import { setSimClock } from "./db/kv";

const STATES = ["AT_ORIGIN", "AT_AIRPORT", "DEPARTED", "IN_FLIGHT", "CONNECTION", "LANDED", "LEFT_AIRPORT", "ON_ROAD", "NEARBY", "ARRIVED"] as const;

export async function adminOverview(channel: Channel) {
  const realNow = Date.now();
  const ctx = await channelClock(channel, realNow);
  const [state, control, settings, cache, u, logs, guests] = await Promise.all([
    buildPublicState(channel, ctx),
    getControl(channel),
    getSettings(),
    getFlightCache(channel, ctx.legs.length),
    usage(realNow),
    (await getDb()).query<{ at: string; channel: string; provider: string; ok: boolean; calls: number; duration_ms: number; message: string }>(
      "select at, channel, provider, ok, calls, duration_ms, message from recibida_api_log where channel = $1 order by id desc limit 15",
      [channel],
    ),
    listGuests(),
  ]);
  const live = channel === "live";
  const remaining = remainingCalls(u, cfg.api);
  const { phase, window } = flightPhase(ctx.legs, cache, ctx.now, cfg.api);
  const intervalSec = computeIntervalSec({ phase, now: ctx.now, window, remainingCalls: live ? remaining : 1e9, api: cfg.api });
  const chain = providerChain(channel);
  const guardReason = guard({
    live,
    recuerdo: live && settings.recuerdo,
    paused: control.apiPaused,
    providerConfigured: chain.length > 0,
    now: ctx.now,
    window,
    remainingCalls: live ? remaining : 1e9,
    intervalSec,
    fetchedAt: cache.fetchedAt,
    nextAllowedAt: cache.nextAllowedAt,
  });
  const lastMs = cache.fetchedAt ? Date.parse(cache.fetchedAt) : null;
  return {
    channel,
    state,
    control,
    settings,
    sim: ctx.clock,
    legs: ctx.legs,
    route: roadRoute(ctx.legs),
    states: statesFor(ctx.legs.length),
    health: {
      provider: live ? activeProvider() : "mock",
      providersConfigured: Object.fromEntries(
        Object.entries(providerRegistry).map(([k, p]) => [k, p.configured()]),
      ),
      chain: chain.map((p) => p.name),
      usage: { ...u, dailyCap: cfg.api.dailyCap, monthlyCap: cfg.api.monthlyCap, testCap: cfg.api.providerTestDailyCap, remaining },
      window: { start: new Date(window.start).toISOString(), end: new Date(window.end).toISOString() },
      phase,
      intervalSec: Number.isFinite(intervalSec) ? intervalSec : null,
      guard: guardReason,
      nextRefreshAt: lastMs !== null && Number.isFinite(intervalSec) ? new Date(lastMs + intervalSec * 1000).toISOString() : null,
      cache: {
        fetchedAt: cache.fetchedAt,
        lastAttemptAt: cache.lastAttemptAt,
        lastError: cache.lastError,
        consecutiveFailures: cache.consecutiveFailures,
        nextAllowedAt: cache.nextAllowedAt,
        providerUsed: cache.providerUsed,
        totalProviderCalls: cache.totalProviderCalls,
        legs: cache.legs,
      },
      logs,
      db: (await getDb()).kind,
      cronConfigured: Boolean(process.env.CRON_SECRET),
      cronLastAt: await kvGet<string>("cron:last"),
      pending: pendingConfig(),
    },
    guests: {
      list: guests,
      counts: {
        total: guests.length,
        yes: guests.filter((g) => g.rsvp === "yes").length,
        maybe: guests.filter((g) => g.rsvp === "maybe").length,
        no: guests.filter((g) => g.rsvp === "no").length,
        pending: guests.filter((g) => g.status === "pending").length,
        approved: guests.filter((g) => g.status === "approved").length,
        rejected: guests.filter((g) => g.status === "rejected").length,
      },
      requireApproval: settings.requireApproval,
      paraEllaKey: paraEllaKey(),
    },
  };
}

export async function adminActivities() {
  const [settings, wall, predictions, rank] = await Promise.all([getSettings(), wallState(null, { admin: true }), listPredictions(null), ranking()]);
  const db = await getDb();
  const quizAttempts = await db.query<{ guest_id: string; name: string; score: number; finished: boolean; current_index: number }>(
    `select q.guest_id, g.display_name as name, q.score, (q.finished_at is not null) as finished, q.current_index
     from recibida_quiz_attempts q join recibida_guests g on g.id = q.guest_id order by q.score desc`,
  );
  return {
    settings,
    quizEnabled: cfg.quiz.enabled,
    driveDefault: cfg.driveFolderUrl,
    quizDefault: cfg.quiz.questions,
    wall,
    predictions,
    ranking: rank,
    quizAttempts,
    bingo: await bingoWinners({ withIds: true }),
  };
}

// ---------------------------------------------------------------------------
// Acciones
// ---------------------------------------------------------------------------

const stateEnum = z.enum(STATES);

export const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("setState"), state: stateEnum }),
  z.object({ action: z.literal("step"), dir: z.union([z.literal(1), z.literal(-1)]) }),
  z.object({ action: z.literal("auto") }),
  z.object({ action: z.literal("leftAirport") }),
  z.object({ action: z.literal("locality"), index: z.number().int().min(0).max(100) }),
  z.object({ action: z.literal("gps"), lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) }),
  z.object({ action: z.literal("arrived") }),
  z.object({ action: z.literal("message"), text: z.string().max(200).nullable() }),
  z.object({ action: z.literal("eta"), iso: z.string().datetime({ offset: true }).nullable() }),
  z.object({ action: z.literal("pauseApi"), paused: z.boolean() }),
  z.object({ action: z.literal("refreshNow") }),
  z.object({ action: z.literal("resetTracker") }),
  z.object({ action: z.literal("sim"), op: z.enum(["start", "pause", "reset", "speed", "scenario", "jump"]), speed: z.number().min(1).max(3600).optional(), scenario: z.enum(["directo", "escala", "fallas"]).optional(), minutes: z.number().min(-1440).max(1440).optional() }),
  z.object({ action: z.literal("settings"), recuerdo: z.boolean().optional(), wallRevealed: z.boolean().optional(), quizOpen: z.boolean().optional(), bingoOpen: z.boolean().optional(), requireApproval: z.boolean().optional(), driveFolderUrl: z.string().max(500).nullable().optional() }),
  z.object({ action: z.literal("quizQuestions"), questions: z.array(z.object({ q: z.string().min(1).max(200), options: z.array(z.string().min(1).max(80)).min(2).max(4), correct: z.number().int().min(0).max(3) })).max(30).nullable() }),
  z.object({ action: z.literal("quizReset"), guestId: z.string().uuid().nullable() }),
  z.object({ action: z.literal("prediction"), op: z.enum(["create", "resolve", "status", "delete", "deleteComment"]), id: z.string().max(40).optional(), question: z.string().max(200).optional(), options: z.array(z.string().min(1).max(60)).min(2).max(6).optional(), points: z.number().int().min(0).max(1000).optional(), option: z.string().max(40).optional(), status: z.enum(["open", "closed"]).optional(), guestId: z.string().uuid().optional() }),
  z.object({ action: z.literal("wall"), op: z.enum(["hide", "show", "delete"]), id: z.string().uuid() }),
  z.object({ action: z.literal("deleteGuest"), id: z.string().uuid() }),
  z.object({ action: z.literal("bingoReset"), guestId: z.string().uuid().optional() }),
  z.object({ action: z.literal("resetTestData"), confirm: z.literal("BORRAR") }),
  z.object({ action: z.literal("guestStatus"), id: z.string().uuid(), status: z.enum(["approved", "rejected", "pending"]) }),
  z.object({ action: z.literal("approveAll") }),
]);

export type AdminAction = z.infer<typeof actionSchema>;

export async function runAction(channel: Channel, a: AdminAction): Promise<Record<string, unknown> | void> {
  const ctx = await channelClock(channel);
  const nowIso = new Date(ctx.now).toISOString();
  const route = roadRoute(ctx.legs);
  const force = (state: PackageState) => patchControl(channel, { override: { state, at: nowIso } });

  switch (a.action) {
    case "setState":
      await force(a.state);
      return;
    case "step": {
      const st = await buildPublicState(channel, ctx);
      await force(stepState(st.state, a.dir, ctx.legs.length));
      return;
    }
    case "auto":
      await patchControl(channel, { override: null });
      return;
    case "leftAirport":
      await patchControl(channel, { override: { state: "LEFT_AIRPORT", at: nowIso }, leftAirportAt: nowIso, road: null });
      return;
    case "locality": {
      if (a.index >= route.length) throw new HttpError(400, "Localidad inexistente");
      await patchControl(channel, { override: { state: "ON_ROAD", at: nowIso }, road: localityProgress(route, a.index, ctx.now) });
      return;
    }
    case "gps": {
      // Un envío de ubicación (p. ej. el automático) que llega tarde no debe "des-entregar".
      if ((await getControl(channel)).override?.state === "ARRIVED") return { road: null, ignored: true };
      const road = await gpsProgress({
        position: { lat: a.lat, lon: a.lon },
        venue: { name: cfg.event.venueName, ...cfg.event.coords },
        route,
        avgKmh: cfg.roadAverageKmh,
        now: ctx.now,
      });
      await patchControl(channel, { override: { state: "ON_ROAD", at: nowIso }, road });
      return { road };
    }
    case "arrived":
      await force("ARRIVED");
      return;
    case "message":
      await patchControl(channel, { message: a.text ? { text: cleanText(a.text, 200, true), at: nowIso } : null });
      return;
    case "eta":
      await patchControl(channel, { etaOverride: a.iso ? new Date(a.iso).toISOString() : null });
      return;
    case "pauseApi":
      await patchControl(channel, { apiPaused: a.paused });
      return;
    case "refreshNow": {
      const r = await maybeRefresh(channel, { ctx, force: true, source: "admin" });
      return { refresh: r };
    }
    case "resetTracker":
      await kvSet(`tracker:${channel}`, { ...defaultControl(), apiPaused: (await getControl(channel)).apiPaused });
      if (channel === "sim") await setFlightCache("sim", defaultFlightCache(ctx.legs.length));
      return;
    case "sim": {
      if (channel !== "sim") throw new HttpError(400, "Las acciones de simulación sólo funcionan en modo SIMULACIÓN");
      if (a.op === "reset" || a.op === "scenario") {
        const scenario = a.scenario ?? ctx.clock?.scenario ?? "directo";
        const speed = ctx.clock?.speed ?? 60;
        await setSimClock({ ...defaultSimClock(scenario), speed });
        await kvSet("tracker:sim", defaultControl());
        await setFlightCache("sim", defaultFlightCache(simLegs(scenario).length));
        return;
      }
      await updateSimClock((c, simNow, realNow) => {
        switch (a.op) {
          case "start":
            return { ...c, running: true, simAnchorMs: simNow, realAnchorMs: realNow };
          case "pause":
            return { ...c, running: false, simAnchorMs: simNow, realAnchorMs: realNow };
          case "speed":
            return { ...c, speed: a.speed ?? c.speed, simAnchorMs: simNow, realAnchorMs: realNow };
          case "jump":
            return { ...c, simAnchorMs: Math.max(simStartMs(c.scenario) - 60 * 60_000, simNow + (a.minutes ?? 0) * 60_000), realAnchorMs: realNow };
          default:
            return c;
        }
      });
      return;
    }
    case "settings": {
      const patch: Record<string, unknown> = {};
      for (const k of ["recuerdo", "wallRevealed", "quizOpen", "bingoOpen", "requireApproval"] as const) if (a[k] !== undefined) patch[k] = a[k];
      if (a.driveFolderUrl !== undefined) {
        const url = a.driveFolderUrl?.trim() || null;
        if (url && !/^https:\/\//.test(url)) throw new HttpError(400, "El link de Drive tiene que empezar con https://");
        patch.driveFolderUrl = url;
      }
      await patchSettings(patch);
      return;
    }
    case "quizQuestions":
      if (a.questions?.some((q) => q.correct >= q.options.length)) throw new HttpError(400, "La respuesta correcta no existe entre las opciones");
      await patchSettings({ quizQuestions: a.questions });
      return;
    case "quizReset":
      await quizReset(a.guestId);
      return;
    case "prediction": {
      if (a.op === "create") {
        if (!a.question || !a.options) throw new HttpError(400, "Faltan la pregunta o las opciones");
        await adminPrediction({ op: "create", question: cleanText(a.question, 200, true), options: a.options.map((o) => cleanText(o, 60, true)), points: a.points ?? 100 });
      } else if (a.op === "resolve") {
        if (!a.id || !a.option) throw new HttpError(400, "Falta la opción ganadora");
        await adminPrediction({ op: "resolve", id: a.id, option: a.option });
      } else if (a.op === "status") {
        if (!a.id || !a.status) throw new HttpError(400, "Falta el estado");
        await adminPrediction({ op: "status", id: a.id, status: a.status });
      } else if (a.op === "delete") {
        if (!a.id) throw new HttpError(400, "Falta el id");
        await adminPrediction({ op: "delete", id: a.id });
      } else {
        if (!a.id || !a.guestId) throw new HttpError(400, "Faltan datos");
        await adminPrediction({ op: "deleteComment", id: a.id, guestId: a.guestId });
      }
      return;
    }
    case "wall":
      await wallAdmin({ op: a.op, id: a.id });
      return;
    case "bingoReset":
      await bingoReset(a.guestId);
      return;
    case "deleteGuest":
      await deleteGuest(a.id);
      return;
    case "guestStatus":
      await setGuestStatus(a.id, a.status);
      return;
    case "approveAll":
      return { approved: await approveAllPending() };
    case "resetTestData": {
      // "Empezar limpio" después de las pruebas: invitados (y en cascada sus votos,
      // mensajes y partidas), tracker EN VIVO y ajustes de prueba. No toca la simulación,
      // ni el link de Drive, ni las preguntas del quiz, ni el cupo de la API.
      const db = await getDb();
      await db.query("delete from recibida_guests");
      await db.query("update recibida_prediction_items set status = 'open', correct_option = null");
      await db.query("delete from recibida_rate_limits");
      await kvSet("tracker:live", { ...defaultControl(), apiPaused: (await getControl("live")).apiPaused });
      await patchSettings({ wallRevealed: false, recuerdo: false, bingoOpen: false });
      return;
    }
  }
}

/** Herramienta "probar proveedor": UNA consulta real a un vuelo cualquiera, con tope diario bajo.
 *  Ignora la ventana a propósito (para probar 2–3 días antes). */
export async function providerTest(ident: string, date: string, providerName: string) {
  const p = providerRegistry[providerName];
  if (!p || providerName === "mock") throw new HttpError(400, "Proveedor inválido");
  if (!p.configured()) throw new HttpError(400, `Falta la API key de ${providerName}`);
  const realNow = Date.now();
  const leg = {
    flightNumber: ident,
    ident,
    date,
    originIata: "",
    destIata: "",
    scheduledDeparture: new Date(Date.parse(`${date}T12:00:00Z`)).toISOString(),
    scheduledArrival: new Date(Date.parse(`${date}T23:00:00Z`)).toISOString(),
  };
  let used = 0;
  try {
    const data = await p.fetchLeg(leg, {
      now: realNow,
      legIndex: 0,
      signal: AbortSignal.timeout(cfg.api.requestTimeoutMs),
      reserve: async () => {
        const ok = await reserveTestQuota(realNow, cfg.api);
        if (ok) used++;
        return ok;
      },
    });
    const db = await getDb();
    await db.query("insert into recibida_api_log (channel, provider, ok, calls, message) values ('live', $1, true, $2, $3)", [
      providerName, used, `prueba ${ident}: ${data.status}`,
    ]);
    return { ok: true, data, usage: await usage(realNow) };
  } catch (err) {
    const e = err instanceof ProviderError ? err : new ProviderError("http", (err as Error).message);
    return { ok: false, error: `${e.kind}: ${e.message}`, usage: await usage(realNow) };
  }
}

// re-export para tests
export { sanitizeLeg };
