import { beforeEach, describe, expect, it } from "vitest";
import { cfg } from "@/lib/event";
import { allLines, bingoMark, bingoReset, bingoState, completedLines, newCard } from "@/lib/bingo";
import { ranking } from "@/lib/activities";
import { registerOrLogin, setGuestStatus } from "@/lib/guests";
import { patchSettings } from "@/lib/db/kv";
import { getDb } from "@/lib/db";
import { freshDb } from "./helpers";

const reg = async (firstName: string) => {
  const r = await registerOrLogin({ firstName, lastName: null, contact: null, rsvp: "yes" });
  r.guest = await setGuestStatus(r.guest.id, "approved");
  return r;
};

describe("bingo: cartón", () => {
  it("la config alcanza para los cupos y no repite palabras", () => {
    const b = cfg.bingo;
    expect(b.rows * b.cols).toBe(6);
    expect(Object.values(b.quota).reduce((a, n) => a + n, 0)).toBe(b.rows * b.cols);
    for (const [kind, n] of Object.entries(b.quota)) expect(b.words.filter((w) => w.kind === kind).length).toBeGreaterThanOrEqual(n);
    expect(new Set(b.words.map((w) => w.id)).size).toBe(b.words.length);
  });

  it("cada cartón tiene 6 palabras distintas, respeta el cupo por tipo y casi nunca se repite entre 30 invitados", () => {
    const kind = new Map(cfg.bingo.words.map((w) => [w.id, w.kind]));
    const cards = Array.from({ length: 30 }, () => newCard());
    for (const c of cards) {
      expect(c).toHaveLength(6);
      expect(new Set(c).size).toBe(6);
      for (const [k, n] of Object.entries(cfg.bingo.quota)) expect(c.filter((id) => kind.get(id) === k)).toHaveLength(n);
    }
    expect(new Set(cards.map((c) => [...c].sort().join())).size).toBe(30);
  });

  it("2×3: sólo una fila completa es línea; un cartón cuadrado suma columnas y diagonales", () => {
    expect(allLines(2, 3)).toEqual([
      [0, 1, 2],
      [3, 4, 5],
    ]);
    expect(completedLines([3, 4, 5], 2, 3)).toEqual([[3, 4, 5]]);
    expect(completedLines([0, 3], 2, 3)).toEqual([]); // una "columna" de 2 no cuenta
    expect(completedLines([0, 1], 2, 3)).toEqual([]);
    expect(allLines(4, 4)).toHaveLength(10);
    expect(completedLines([3, 6, 9, 12], 4, 4)).toEqual([[3, 6, 9, 12]]);
  });
});

describe("bingo: juego", () => {
  beforeEach(async () => {
    await freshDb();
  });

  it("un cartón viejo de 16 palabras (guardado antes del cambio) se rehace solo con 6", async () => {
    const ana = await reg("Ana");
    const old = cfg.bingo.words.slice(0, 16).map((w) => w.id);
    const db = await getDb();
    await db.query("insert into recibida_bingo_cards (guest_id, words, marked) values ($1, $2::text::jsonb, '[0,1,2]'::jsonb)", [ana.guest.id, JSON.stringify(old)]);
    const st = await bingoState(ana.guest.id);
    expect(st.cells).toHaveLength(6);
    expect(st.marked).toEqual([]);
  });

  it("no se marca hasta que el admin lo pone en juego; línea y bingo se cantan una sola vez y suman al ranking", async () => {
    const ana = await reg("Ana");
    const first = await bingoState(ana.guest.id);
    expect(first.cells).toHaveLength(6);
    expect((await bingoState(ana.guest.id)).cells.map((c) => c.id)).toEqual(first.cells.map((c) => c.id)); // el cartón se guarda
    await expect(bingoMark(ana.guest.id, 0, true)).rejects.toThrow(/arranca/);

    await patchSettings({ bingoOpen: true });
    for (const i of [0, 3, 1]) expect(await bingoMark(ana.guest.id, i, true)).toEqual({ line: false, full: false });
    expect(await bingoMark(ana.guest.id, 2, true)).toEqual({ line: true, full: false }); // fila de arriba completa
    expect(await bingoMark(ana.guest.id, 4, true)).toEqual({ line: false, full: false }); // la línea no se vuelve a cantar
    expect(await bingoMark(ana.guest.id, 5, true)).toEqual({ line: false, full: true });
    await expect(bingoMark(ana.guest.id, 6, true)).rejects.toThrow(/inválida/);

    const st = await bingoState(ana.guest.id);
    expect(st.winners.lines.map((w) => w.name)).toEqual(["Ana"]);
    expect(st.winners.full.map((w) => w.name)).toEqual(["Ana"]);
    const row = (await ranking()).find((r) => r.guest_id === ana.guest.id)!;
    expect(row.bingo).toBe(cfg.bingo.points.line + cfg.bingo.points.full);

    await bingoReset(ana.guest.id);
    const after = await bingoState(ana.guest.id);
    expect(after.marked).toEqual([]);
    expect(after.winners.full).toEqual([]);
    expect(after.cells.map((c) => c.id)).toEqual(first.cells.map((c) => c.id)); // conserva el cartón
  });
});
