// Quiz, predicciones, muro y ranking.

import { cfg } from "./event";
import { getDb } from "./db";
import { getSettings, kvGet, kvSet } from "./db/kv";
import { HttpError } from "./http";
import type { QuizQuestion } from "./config-types";

// ===========================================================================
// QUIZ
// ===========================================================================

export async function quizQuestions(): Promise<QuizQuestion[]> {
  const s = await getSettings();
  return s.quizQuestions?.length ? s.quizQuestions : cfg.quiz.questions;
}

interface AttemptRow {
  guest_id: string;
  current_index: number;
  question_started_at: string | Date | null;
  score: number;
  correct_count: number;
  answers: { index: number; option: number | null; correct: boolean; points: number; ms: number }[];
  finished_at: string | Date | null;
}

const ms = (v: string | Date | null) => (v === null ? null : new Date(v).getTime());

/** Puntaje: 0 si erra; si acierta, 500 + hasta 500 extra por velocidad. */
export function quizPoints(correct: boolean, elapsedMs: number, limitMs: number): number {
  if (!correct) return 0;
  const speed = Math.max(0, 1 - elapsedMs / limitMs);
  return Math.round(500 + 500 * speed);
}

async function getAttempt(guestId: string): Promise<AttemptRow | null> {
  const db = await getDb();
  const rows = await db.query<AttemptRow>("select * from recibida_quiz_attempts where guest_id = $1", [guestId]);
  return rows[0] ?? null;
}

export async function quizState(guestId: string, now = Date.now()) {
  const [questions, settings, attempt] = await Promise.all([quizQuestions(), getSettings(), getAttempt(guestId)]);
  const limitMs = cfg.quiz.secondsPerQuestion * 1000;
  let question = null;
  if (attempt && !attempt.finished_at && attempt.current_index < questions.length) {
    const q = questions[attempt.current_index];
    const started = ms(attempt.question_started_at);
    question = {
      index: attempt.current_index,
      q: q.q,
      options: q.options,
      started: started !== null,
      remainingMs: started !== null ? Math.max(0, limitMs - (now - started)) : limitMs,
    };
  }
  return {
    title: cfg.quiz.title,
    open: settings.quizOpen,
    total: questions.length,
    secondsPerQuestion: cfg.quiz.secondsPerQuestion,
    attempt: attempt
      ? { index: attempt.current_index, score: attempt.score, correct: attempt.correct_count, finished: Boolean(attempt.finished_at) }
      : null,
    question,
  };
}

export async function quizStart(guestId: string) {
  const settings = await getSettings();
  if (!settings.quizOpen) throw new HttpError(409, "El quiz está cerrado por ahora.");
  const db = await getDb();
  await db.query("insert into recibida_quiz_attempts (guest_id) values ($1) on conflict (guest_id) do nothing", [guestId]);
}

/** Marca el inicio de la pregunta actual (si no estaba marcado). El cronómetro corre en el servidor. */
export async function quizBeginQuestion(guestId: string) {
  const db = await getDb();
  await db.query(
    `update recibida_quiz_attempts set question_started_at = coalesce(question_started_at, now())
     where guest_id = $1 and finished_at is null`,
    [guestId],
  );
}

export async function quizAnswer(guestId: string, index: number, option: number | null, now = Date.now()) {
  const settings = await getSettings();
  if (!settings.quizOpen) throw new HttpError(409, "El quiz está cerrado por ahora.");
  const questions = await quizQuestions();
  const attempt = await getAttempt(guestId);
  if (!attempt || attempt.finished_at) throw new HttpError(409, "No hay una partida en curso.");
  if (attempt.current_index !== index) throw new HttpError(409, "Esa pregunta ya fue respondida.");
  const started = ms(attempt.question_started_at);
  if (started === null) throw new HttpError(409, "La pregunta todavía no empezó.");
  const q = questions[index];
  if (!q) throw new HttpError(400, "Pregunta inexistente.");
  const limitMs = cfg.quiz.secondsPerQuestion * 1000;
  const elapsed = Math.max(0, now - started);
  const inTime = elapsed <= limitMs + 1500; // margen por latencia
  const correct = inTime && option !== null && option === q.correct;
  const points = quizPoints(correct, Math.min(elapsed, limitMs), limitMs);
  const isLast = index + 1 >= questions.length;
  const db = await getDb();
  const rows = await db.query<AttemptRow>(
    `update recibida_quiz_attempts set
       current_index = current_index + 1,
       question_started_at = null,
       score = score + $3,
       correct_count = correct_count + $4,
       answers = answers || $5::text::jsonb,
       finished_at = case when $6 then now() else null end
     where guest_id = $1 and current_index = $2 and finished_at is null
     returning *`,
    [guestId, index, points, correct ? 1 : 0, JSON.stringify([{ index, option, correct, points, ms: elapsed }]), isLast],
  );
  if (!rows[0]) throw new HttpError(409, "Esa pregunta ya fue respondida.");
  return { correct, correctIndex: q.correct, points, score: rows[0].score, finished: isLast, timedOut: !inTime };
}

export async function quizReset(guestId: string | null) {
  const db = await getDb();
  if (guestId) await db.query("delete from recibida_quiz_attempts where guest_id = $1", [guestId]);
  else await db.query("delete from recibida_quiz_attempts");
}

// ===========================================================================
// PREDICCIONES
// ===========================================================================

export interface PredictionItem {
  id: string;
  question: string;
  options: { id: string; label: string }[];
  points: number;
  sort: number;
  status: "open" | "closed" | "resolved";
  correct_option: string | null;
}

export async function ensurePredictionsSeeded() {
  if (await kvGet<boolean>("predictions_seeded")) return;
  const db = await getDb();
  for (const [i, p] of cfg.predictions.entries()) {
    await db.query(
      `insert into recibida_prediction_items (id, question, options, points, sort) values ($1,$2,$3::text::jsonb,$4,$5)
       on conflict (id) do nothing`,
      [p.id, p.question, JSON.stringify(p.options), p.points, i],
    );
  }
  await kvSet("predictions_seeded", true);
}

export async function listPredictions(guestId: string | null) {
  await ensurePredictionsSeeded();
  const db = await getDb();
  const [items, counts, mine, feed] = await Promise.all([
    db.query<PredictionItem>("select id, question, options, points, sort, status, correct_option from recibida_prediction_items order by sort, created_at"),
    db.query<{ item_id: string; option_id: string; n: number }>(
      "select item_id, option_id, count(*)::int as n from recibida_prediction_votes group by item_id, option_id",
    ),
    guestId
      ? db.query<{ item_id: string; option_id: string; comment: string | null }>(
          "select item_id, option_id, comment from recibida_prediction_votes where guest_id = $1",
          [guestId],
        )
      : Promise.resolve([]),
    db.query<{ item_id: string; guest_id: string; name: string; option_id: string; comment: string | null; updated_at: string }>(
      `select v.item_id, v.guest_id, g.display_name as name, v.option_id, v.comment, v.updated_at
       from recibida_prediction_votes v join recibida_guests g on g.id = v.guest_id
       where g.status = 'approved'
       order by v.updated_at desc limit 400`,
    ),
  ]);
  return items.map((it) => ({
    ...it,
    counts: Object.fromEntries(it.options.map((o) => [o.id, counts.find((c) => c.item_id === it.id && c.option_id === o.id)?.n ?? 0])),
    mine: mine.find((m) => m.item_id === it.id) ?? null,
    feed: feed
      .filter((f) => f.item_id === it.id)
      .slice(0, 40)
      .map((f) => ({ guestId: f.guest_id, name: f.name, option: f.option_id, comment: f.comment, at: f.updated_at })),
  }));
}

export async function votePrediction(guestId: string, itemId: string, optionId: string, comment: string | null) {
  await ensurePredictionsSeeded();
  const db = await getDb();
  const rows = await db.query<PredictionItem>("select * from recibida_prediction_items where id = $1", [itemId]);
  const item = rows[0];
  if (!item) throw new HttpError(404, "Esa predicción no existe.");
  if (item.status !== "open") throw new HttpError(409, "Esta predicción ya está cerrada.");
  if (!item.options.some((o) => o.id === optionId)) throw new HttpError(400, "Opción inválida.");
  await db.query(
    `insert into recibida_prediction_votes (item_id, guest_id, option_id, comment) values ($1,$2,$3,$4)
     on conflict (item_id, guest_id) do update set option_id = excluded.option_id, comment = excluded.comment, updated_at = now()`,
    [itemId, guestId, optionId, comment],
  );
}

export async function adminPrediction(op:
  | { op: "create"; question: string; options: string[]; points: number }
  | { op: "resolve"; id: string; option: string }
  | { op: "status"; id: string; status: "open" | "closed" }
  | { op: "delete"; id: string }
  | { op: "deleteComment"; id: string; guestId: string },
) {
  await ensurePredictionsSeeded();
  const db = await getDb();
  switch (op.op) {
    case "create": {
      const id = `p${Date.now().toString(36)}`;
      const options = op.options.map((label, i) => ({ id: `o${i + 1}`, label }));
      await db.query(
        `insert into recibida_prediction_items (id, question, options, points, sort)
         values ($1, $2, $3::text::jsonb, $4, (select coalesce(max(sort), 0) + 1 from recibida_prediction_items))`,
        [id, op.question, JSON.stringify(options), op.points],
      );
      return;
    }
    case "resolve":
      await db.query("update recibida_prediction_items set status = 'resolved', correct_option = $2 where id = $1", [op.id, op.option]);
      return;
    case "status":
      await db.query("update recibida_prediction_items set status = $2, correct_option = null where id = $1", [op.id, op.status]);
      return;
    case "delete":
      await db.query("delete from recibida_prediction_items where id = $1", [op.id]);
      return;
    case "deleteComment":
      await db.query("update recibida_prediction_votes set comment = null where item_id = $1 and guest_id = $2", [op.id, op.guestId]);
      return;
  }
}

// ===========================================================================
// MURO
// ===========================================================================

interface WallRow {
  id: string;
  guest_id: string;
  name: string;
  text: string;
  emoji: string | null;
  photo: string | null;
  hidden: boolean;
  created_at: string;
}

export async function wallState(guestId: string | null, opts: { admin?: boolean } = {}) {
  const settings = await getSettings();
  const db = await getDb();
  const revealed = settings.wallRevealed || !cfg.wall.hiddenUntilReveal || settings.recuerdo;
  const count = (await db.query<{ n: number }>("select count(*)::int as n from recibida_wall_messages where not hidden"))[0].n;
  const mine = guestId
    ? (await db.query<WallRow>("select id, guest_id, text, emoji, photo, hidden, created_at from recibida_wall_messages where guest_id = $1", [guestId]))[0] ?? null
    : null;
  let messages: WallRow[] | null = null;
  if (revealed || opts.admin) {
    messages = await db.query<WallRow>(
      `select m.id, m.guest_id, g.display_name as name, m.text, m.emoji, m.photo, m.hidden, m.created_at
       from recibida_wall_messages m join recibida_guests g on g.id = m.guest_id
       ${opts.admin ? "" : "where not m.hidden and g.status = 'approved'"}
       order by m.created_at asc`,
    );
  }
  return { revealed, count: cfg.wall.showCountWhileHidden || revealed ? count : null, mine, messages };
}

export async function wallPost(guestId: string, text: string, emoji: string | null, photo: string | null) {
  const db = await getDb();
  await db.query(
    `insert into recibida_wall_messages (guest_id, text, emoji, photo) values ($1,$2,$3,$4)
     on conflict (guest_id) do update set text = excluded.text, emoji = excluded.emoji, photo = excluded.photo, updated_at = now()`,
    [guestId, text, emoji, photo],
  );
}

export async function wallAdmin(op: { op: "hide" | "show" | "delete"; id: string }) {
  const db = await getDb();
  if (op.op === "delete") await db.query("delete from recibida_wall_messages where id = $1", [op.id]);
  else await db.query("update recibida_wall_messages set hidden = $2 where id = $1", [op.id, op.op === "hide"]);
}

// ===========================================================================
// RANKING (quiz + predicciones acertadas)
// ===========================================================================

export async function ranking() {
  const db = await getDb();
  const { line, full } = cfg.bingo.points;
  return db.query<{ guest_id: string; name: string; quiz: number; predictions: number; bingo: number; total: number; played: boolean }>(
    `select g.id as guest_id, g.display_name as name,
            coalesce(q.score, 0)::int as quiz,
            coalesce(p.pts, 0)::int as predictions,
            coalesce(b.pts, 0)::int as bingo,
            (coalesce(q.score, 0) + coalesce(p.pts, 0) + coalesce(b.pts, 0))::int as total,
            (q.guest_id is not null) as played
     from recibida_guests g
     left join recibida_quiz_attempts q on q.guest_id = g.id
     left join (
       select v.guest_id, sum(i.points) as pts
       from recibida_prediction_votes v
       join recibida_prediction_items i on i.id = v.item_id
       where i.status = 'resolved' and i.correct_option = v.option_id
       group by v.guest_id
     ) p on p.guest_id = g.id
     left join (
       select guest_id,
              (case when line_at is not null then $1::int else 0 end) + (case when full_at is not null then $2::int else 0 end) as pts
       from recibida_bingo_cards
       where line_at is not null or full_at is not null
     ) b on b.guest_id = g.id
     where g.status = 'approved' and (q.guest_id is not null or p.pts is not null or b.pts is not null)
     order by total desc, g.created_at asc
     limit 200`,
    [line, full],
  );
}
