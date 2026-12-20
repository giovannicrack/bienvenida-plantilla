import { beforeEach, describe, expect, it } from "vitest";
import { cfg } from "@/lib/event";
import { listPredictions, quizAnswer, quizBeginQuestion, quizPoints, quizStart, quizState, ranking, votePrediction, wallPost, wallState, adminPrediction, quizReset } from "@/lib/activities";
import { registerOrLogin, loginByContact, normalizeContact, setGuestStatus } from "@/lib/guests";
import { patchSettings } from "@/lib/db/kv";
import { getDb } from "@/lib/db";
import { freshDb } from "./helpers";

/** Registro + aprobación del admin (como pasa en la fiesta). */
const reg = async (firstName: string, contact: string | null = null) => {
  const r = await registerOrLogin({ firstName, lastName: null, contact, rsvp: "yes" });
  r.guest = await setGuestStatus(r.guest.id, "approved");
  return r;
};

describe("invitados", () => {
  beforeEach(async () => {
    await freshDb();
  });
  it("un celular = un invitado: no se duplica el registro y se vuelve a entrar sólo con el celu", async () => {
    expect(normalizeContact(" Ana@Mail.COM ")).toBe("ana@mail.com");
    expect(normalizeContact("+54 9 341 555-1234")).toBe("5493415551234");
    const a = await reg("Ana", "+54 9 341 555-1234");
    // Mismo celular escrito distinto (y hasta otro nombre): "¡ya estás registrado/a!", no un pedido nuevo.
    await expect(registerOrLogin({ firstName: "Anita", lastName: null, contact: "341 15 555-1234", rsvp: "yes" })).rejects.toThrow(/ya estás registrado/);
    expect((await loginByContact("3415551234"))?.guest.id).toBe(a.guest.id);
    expect(await loginByContact("999999999")).toBeNull();
    // entrar desde otro dispositivo NO invalida la sesión del primero (mismo token)
    expect((await loginByContact("+54 9 341 555 1234"))?.token).toBe(a.token);
  });

  it("si dos números comparten los últimos dígitos, el login pide el nombre", async () => {
    const db = await getDb();
    const a = await reg("Ana", "+54 9 341 555-1234");
    const b = await reg("Beto", "+54 9 11 4777-0000");
    // Forzamos el empate (rarísimo en la vida real) para probar el desempate por nombre.
    await db.query("update recibida_guests set contact = $2 where id = $1", [b.guest.id, "5491165551234"]);
    await expect(loginByContact("555-1234")).rejects.toThrow(/nombre/);
    expect((await loginByContact("555-1234", "beto"))?.guest.id).toBe(b.guest.id);
    expect((await loginByContact("+54 9 341 555-1234"))?.guest.id).toBe(a.guest.id); // exacto: sin empate
  });
});

describe("quiz", () => {
  beforeEach(async () => {
    await freshDb();
  });
  it("puntaje por acierto + velocidad", () => {
    expect(quizPoints(false, 1000, 20000)).toBe(0);
    expect(quizPoints(true, 0, 20000)).toBe(1000);
    expect(quizPoints(true, 20000, 20000)).toBe(500);
    expect(quizPoints(true, 10000, 20000)).toBe(750);
  });

  it("partida completa, una sola vez, cronómetro del servidor", async () => {
    const { guest } = await reg("Juli");
    await quizStart(guest.id);
    await quizBeginQuestion(guest.id);
    const qs = cfg.quiz.questions;
    let t = Date.now();
    for (let i = 0; i < qs.length; i++) {
      const st = await quizState(guest.id, t);
      expect(st.question?.index).toBe(i);
      expect(st.question).not.toHaveProperty("correct"); // la respuesta nunca viaja al cliente
      const r = await quizAnswer(guest.id, i, i === 0 ? (qs[0].correct + 1) % 4 : qs[i].correct, t + 2000);
      expect(r.correct).toBe(i !== 0);
      if (!r.finished) await quizBeginQuestion(guest.id);
      t += 3000;
    }
    const end = await quizState(guest.id);
    expect(end.attempt?.finished).toBe(true);
    expect(end.attempt?.correct).toBe(qs.length - 1);
    // no se puede volver a responder ni empezar de nuevo
    await expect(quizAnswer(guest.id, 0, 0)).rejects.toThrow();
    await quizStart(guest.id);
    expect((await quizState(guest.id)).attempt?.finished).toBe(true);
    // el admin puede resetear
    await quizReset(guest.id);
    expect((await quizState(guest.id)).attempt).toBeNull();
  });

  it("responder fuera de tiempo no suma; doble respuesta se rechaza", async () => {
    const { guest } = await reg("Tomi");
    await quizStart(guest.id);
    await quizBeginQuestion(guest.id);
    const late = await quizAnswer(guest.id, 0, cfg.quiz.questions[0].correct, Date.now() + (cfg.quiz.secondsPerQuestion + 5) * 1000);
    expect(late).toMatchObject({ correct: false, points: 0, timedOut: true });
    await expect(quizAnswer(guest.id, 0, 0)).rejects.toThrow(/ya fue respondida/);
  });

  it("quiz cerrado", async () => {
    const { guest } = await reg("Cami");
    await patchSettings({ quizOpen: false });
    await expect(quizStart(guest.id)).rejects.toThrow(/cerrado/);
  });
});

describe("predicciones, muro y ranking", () => {
  beforeEach(async () => {
    await freshDb();
  });
  it("votar, comentar, cambiar voto, resolver y sumar al ranking", async () => {
    const a = (await reg("Ana")).guest;
    const b = (await reg("Beto")).guest;
    await votePrediction(a.id, "llora", "si", "llora en el abrazo 1");
    await votePrediction(b.id, "llora", "no", null);
    await votePrediction(b.id, "llora", "si", "cambié de idea"); // cambiar voto
    let items = await listPredictions(a.id);
    const llora = items.find((i) => i.id === "llora")!;
    expect(llora.counts).toEqual({ si: 2, no: 0 });
    expect(llora.mine?.option_id).toBe("si");
    expect(llora.feed.map((f) => f.comment)).toContain("llora en el abrazo 1");
    await expect(votePrediction(a.id, "llora", "inexistente", null)).rejects.toThrow();

    await votePrediction(a.id, "acento", "no", null);
    await adminPrediction({ op: "resolve", id: "llora", option: "si" });
    await adminPrediction({ op: "resolve", id: "acento", option: "si" });
    await expect(votePrediction(a.id, "llora", "no", null)).rejects.toThrow(/cerrada/);
    const r = await ranking();
    expect(r.find((x) => x.guest_id === a.id)?.predictions).toBe(100);
    expect(r.find((x) => x.guest_id === b.id)?.predictions).toBe(100);

    await adminPrediction({ op: "deleteComment", id: "llora", guestId: a.id });
    items = await listPredictions(a.id);
    expect(items.find((i) => i.id === "llora")!.feed.find((f) => f.guestId === a.id)?.comment).toBeNull();
  });

  it("muro oculto hasta revelar: se ve la cantidad, no el contenido", async () => {
    const a = (await reg("Ana")).guest;
    await wallPost(a.id, "¡Bienvenida!", "❤️", null);
    await wallPost(a.id, "¡Bienvenida de nuevo!", "🎉", null); // edita, no duplica
    let w = await wallState(null);
    expect(w).toMatchObject({ revealed: false, count: 1, messages: null });
    expect((await wallState(a.id)).mine?.text).toBe("¡Bienvenida de nuevo!");
    await patchSettings({ wallRevealed: true });
    w = await wallState(null);
    expect(w.messages?.[0]).toMatchObject({ name: "Ana", text: "¡Bienvenida de nuevo!" });
  });

  it("el texto de usuarios se guarda tal cual (React lo escapa al mostrar)", async () => {
    const a = (await reg("<b>Hack</b>")).guest;
    await wallPost(a.id, "<script>alert(1)</script>", null, null);
    const db = await getDb();
    const rows = await db.query<{ text: string }>("select text from recibida_wall_messages");
    expect(rows[0].text).toBe("<script>alert(1)</script>");
  });
});

describe("empezar limpio (botón del admin)", () => {
  beforeEach(async () => {
    await freshDb();
  });
  it("borra invitados y su actividad, reinicia el tracker en vivo, y respeta Drive/preguntas/simulación", async () => {
    const { runAction } = await import("@/lib/admin");
    const { getControl, getSettings, patchControl } = await import("@/lib/db/kv");
    const a = (await reg("Prueba")).guest;
    await votePrediction(a.id, "llora", "si", "test");
    await wallPost(a.id, "hola", null, null);
    await adminPrediction({ op: "resolve", id: "llora", option: "si" });
    await patchSettings({ wallRevealed: true, driveFolderUrl: "https://drive.google.com/x", quizOpen: false });
    await patchControl("live", { override: { state: "ARRIVED", at: "x" }, message: { text: "hola", at: "x" }, apiPaused: true });
    await patchControl("sim", { message: { text: "ensayo", at: "x" } });

    await runAction("live", { action: "resetTestData", confirm: "BORRAR" });

    const db = await getDb();
    const n = async (t: string) => (await db.query<{ n: number }>(`select count(*)::int as n from ${t}`))[0].n;
    expect(await n("recibida_guests")).toBe(0);
    expect(await n("recibida_prediction_votes")).toBe(0);
    expect(await n("recibida_wall_messages")).toBe(0);
    expect((await listPredictions(null)).find((i) => i.id === "llora")?.status).toBe("open");
    const live = await getControl("live");
    expect(live.override).toBeNull();
    expect(live.message).toBeNull();
    expect(live.apiPaused).toBe(true); // la pausa de emergencia no se toca
    const s = await getSettings();
    expect(s.wallRevealed).toBe(false);
    expect(s.driveFolderUrl).toBe("https://drive.google.com/x");
    expect(s.quizOpen).toBe(false);
    expect((await getControl("sim")).message?.text).toBe("ensayo");
  });
});
