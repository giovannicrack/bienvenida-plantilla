// Bingo gallego: un cartón al azar por invitado, se marca a mano (de palabra) y
// el servidor detecta la primera línea y el cartón lleno.

import { randomInt } from "node:crypto";
import type { BingoKind, BingoWord } from "./config-types";
import { getDb } from "./db";
import { getSettings } from "./db/kv";
import { cfg, fill, baseVars } from "./event";
import { HttpError } from "./http";

const B = () => cfg.bingo;
const byId = () => new Map(B().words.map((w) => [w.id, w]));
/** Casillas por cartón. */
const cellCount = () => B().rows * B().cols;

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Cartón nuevo: respeta el cupo por tipo (todos igual de difíciles) y mezcla las posiciones. */
export function newCard(words: BingoWord[] = B().words, quota = B().quota, total = cellCount()): string[] {
  const picked: string[] = [];
  for (const kind of Object.keys(quota) as BingoKind[]) {
    picked.push(...shuffle(words.filter((w) => w.kind === kind)).slice(0, quota[kind]).map((w) => w.id));
  }
  // Si algún tipo no alcanzó su cupo, se completa con cualquier otra palabra.
  const rest = shuffle(words.filter((w) => !picked.includes(w.id)));
  while (picked.length < total && rest.length) picked.push(rest.pop()!.id);
  return shuffle(picked.slice(0, total));
}

/** Líneas que cuentan: cada fila completa. En un cartón cuadrado, además columnas y diagonales
 *  (en uno rectangular como 2×3, una "columna" de 2 sería demasiado fácil). */
export function allLines(rows: number, cols: number): number[][] {
  const lines: number[][] = [];
  for (let r = 0; r < rows; r++) lines.push(Array.from({ length: cols }, (_, c) => r * cols + c));
  if (rows === cols) {
    for (let c = 0; c < cols; c++) lines.push(Array.from({ length: rows }, (_, r) => r * cols + c));
    lines.push(Array.from({ length: rows }, (_, i) => i * cols + i));
    lines.push(Array.from({ length: rows }, (_, i) => i * cols + (cols - 1 - i)));
  }
  return lines;
}

export function completedLines(marked: number[], rows: number, cols: number): number[][] {
  const set = new Set(marked);
  return allLines(rows, cols).filter((l) => l.every((i) => set.has(i)));
}

interface CardRow {
  words: string[];
  marked: number[];
  line_at: string | null;
  full_at: string | null;
}

async function loadCard(guestId: string): Promise<CardRow> {
  const db = await getDb();
  const known = byId();
  const rows = await db.query<CardRow>("select words, marked, line_at, full_at from recibida_bingo_cards where guest_id = $1", [guestId]);
  const row = rows[0];
  // Cartón válido: mismo tamaño y todas las palabras siguen en la config (si no, se arma uno nuevo).
  if (row && row.words.length === cellCount() && row.words.every((id) => known.has(id))) return row;
  const words = newCard();
  const fresh = await db.query<CardRow>(
    `insert into recibida_bingo_cards (guest_id, words, marked) values ($1, $2::text::jsonb, '[]'::jsonb)
     on conflict (guest_id) do update set words = excluded.words, marked = '[]'::jsonb, line_at = null, full_at = null, updated_at = now()
     returning words, marked, line_at, full_at`,
    [guestId, JSON.stringify(words)],
  );
  return fresh[0];
}

export async function bingoWinners(opts: { withIds?: boolean } = {}) {
  const db = await getDb();
  const rows = await db.query<{ guest_id: string; name: string; line_at: string | null; full_at: string | null }>(
    `select b.guest_id, g.display_name as name, b.line_at, b.full_at
     from recibida_bingo_cards b join recibida_guests g on g.id = b.guest_id
     where g.status = 'approved' and (b.line_at is not null or b.full_at is not null)`,
  );
  const sortBy = (k: "line_at" | "full_at") =>
    rows.filter((r) => r[k]).sort((a, b) => Date.parse(a[k]!) - Date.parse(b[k]!)).map((r) => ({ name: r.name, at: r[k]!, ...(opts.withIds ? { guestId: r.guest_id } : {}) }));
  return { lines: sortBy("line_at").slice(0, 10), full: sortBy("full_at").slice(0, 10) };
}

export async function bingoState(guestId: string) {
  const [settings, card, winners] = await Promise.all([getSettings(), loadCard(guestId), bingoWinners()]);
  const known = byId();
  const { rows, cols } = B();
  return {
    title: B().title,
    subtitle: fill(B().subtitle, baseVars()),
    open: settings.bingoOpen,
    rows,
    cols,
    points: B().points,
    cells: card.words.map((id) => {
      const w = known.get(id)!;
      return { id, word: w.word, meaning: w.meaning, kind: w.kind };
    }),
    marked: card.marked,
    lines: completedLines(card.marked, rows, cols),
    lineAt: card.line_at,
    fullAt: card.full_at,
    winners,
  };
}

/** Marca o desmarca una casilla. Devuelve si en esta jugada se cantó línea o bingo por primera vez. */
export async function bingoMark(guestId: string, index: number, on: boolean) {
  const settings = await getSettings();
  if (!settings.bingoOpen) throw new HttpError(409, `El bingo arranca cuando llegue ${cfg.guestOfHonor.name} 🙂`);
  const { rows, cols } = B();
  if (index < 0 || index >= rows * cols) throw new HttpError(400, "Casilla inválida");
  const card = await loadCard(guestId);
  const set = new Set(card.marked);
  if (on) set.add(index);
  else set.delete(index);
  const marked = [...set].sort((a, b) => a - b);
  const newLine = !card.line_at && completedLines(marked, rows, cols).length > 0;
  const newFull = !card.full_at && marked.length === rows * cols;
  const db = await getDb();
  await db.query(
    `update recibida_bingo_cards set marked = $2::text::jsonb, updated_at = now(),
       line_at = case when $3 and line_at is null then now() else line_at end,
       full_at = case when $4 and full_at is null then now() else full_at end
     where guest_id = $1`,
    [guestId, JSON.stringify(marked), newLine, newFull],
  );
  return { line: newLine, full: newFull };
}

/** Admin: anula lo de un invitado (marcas, línea y bingo) o de todos. */
export async function bingoReset(guestId?: string) {
  const db = await getDb();
  const sql = "update recibida_bingo_cards set marked = '[]'::jsonb, line_at = null, full_at = null, updated_at = now()";
  if (guestId) await db.query(`${sql} where guest_id = $1`, [guestId]);
  else await db.query(sql);
}
