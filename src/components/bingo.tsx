"use client";

import { useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { api } from "@/lib/client/api";
import { usePoll } from "@/lib/client/hooks";
import { formatTime } from "@/lib/time";
import { useConfig } from "./config-context";
import { SectionTitle, Spinner } from "./postal";

type Kind = "expr" | "vocab" | "cat";
interface Cell {
  id: string;
  word: string;
  meaning: string;
  kind: Kind;
}
interface Winner {
  name: string;
  at: string;
}
interface BingoState {
  title: string;
  subtitle: string;
  open: boolean;
  rows: number;
  cols: number;
  points: { line: number; full: number };
  cells: Cell[];
  marked: number[];
  lines: number[][];
  lineAt: string | null;
  fullAt: string | null;
  winners: { lines: Winner[]; full: Winner[] };
}

const KIND: Record<Kind, { tag: string; bg: string }> = {
  expr: { tag: "", bg: "bg-card" },
  vocab: { tag: "≠", bg: "bg-celeste/25" },
  cat: { tag: "CAT", bg: "bg-sol/30" },
};

/** Misma regla que el servidor (src/lib/bingo.ts): filas; columnas y diagonales sólo si es cuadrado. */
function linesOf(marked: number[], rows: number, cols: number): number[][] {
  const set = new Set(marked);
  const all: number[][] = [];
  for (let r = 0; r < rows; r++) all.push(Array.from({ length: cols }, (_, c) => r * cols + c));
  if (rows === cols) {
    for (let c = 0; c < cols; c++) all.push(Array.from({ length: rows }, (_, r) => r * cols + c));
    all.push(Array.from({ length: rows }, (_, i) => i * cols + i));
    all.push(Array.from({ length: rows }, (_, i) => i * cols + (cols - 1 - i)));
  }
  return all.filter((l) => l.every((i) => set.has(i)));
}

async function confetti() {
  const c = (await import("canvas-confetti")).default;
  const base = { colors: ["#d8432f", "#f5b321", "#7fb3d5", "#4f7d2c"], disableForReducedMotion: true };
  c({ ...base, particleCount: 120, spread: 90, startVelocity: 50, origin: { x: 0.5, y: 0.7 } });
}

export function Bingo() {
  const { data, setData, error, loading, refresh } = usePoll<BingoState>("/api/bingo", 8000);
  const [party, setParty] = useState<"line" | "full" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const queue = useRef(Promise.resolve());
  const pending = useRef(0);
  const name = useConfig().name;

  if (loading && !data) return <Spinner />;
  if (!data) return <p className="text-sello font-semibold">{error?.message ?? "No pude cargar el bingo."}</p>;
  const st = data;
  const lit = new Set(st.lines.flat());

  function toggle(i: number) {
    if (!st.open) {
      setNotice(`Todavía no arrancó: se juega cuando llegue ${name}. ¡Andá estudiando tu cartón! 👀`);
      return;
    }
    const on = !st.marked.includes(i);
    if (on) navigator.vibrate?.(15);
    setData((prev) => {
      if (!prev) return prev;
      const marked = on ? [...new Set([...prev.marked, i])] : prev.marked.filter((x) => x !== i);
      return { ...prev, marked, lines: linesOf(marked, prev.rows, prev.cols) };
    });
    pending.current++;
    // Una jugada por vez: así dos toques rápidos no se pisan en el servidor.
    queue.current = queue.current.then(async () => {
      try {
        const r = await api<{ result: { line: boolean; full: boolean }; state: BingoState }>("/api/bingo", { body: { index: i, on } });
        if (--pending.current === 0) setData(r.state);
        if (r.result.full || r.result.line) {
          setParty(r.result.full ? "full" : "line");
          confetti();
        }
      } catch (e) {
        pending.current--;
        setNotice((e as Error).message);
        refresh();
      }
    });
  }

  const myLines = st.lines.length;
  const square = st.rows === st.cols;
  // Cartón chico (pocas columnas) → casillas grandes: letra más grande.
  const big = st.cols <= 3;
  return (
    <div className="space-y-5">
      <SectionTitle kicker={st.title} title="¿Cuántas veces dice «vale»?" />

      <div className={`rounded-[14px] border-2 border-ink p-3 ${st.open ? "bg-yerba text-card" : "bg-paper-2"}`}>
        <p className="font-bold">{st.open ? "🟢 ¡En juego!" : `⏳ Arranca cuando llegue ${name}`}</p>
        <p className="text-[0.88rem] mt-0.5 opacity-90">{st.subtitle}. Vale hacérsela decir 😏</p>
      </div>

      <div
        className={`grid ${big ? "gap-2.5" : "gap-1.5"}`}
        style={{ gridTemplateColumns: `repeat(${st.cols}, minmax(0, 1fr))` }}
        role="grid"
        aria-label="Tu cartón de bingo"
      >
        {st.cells.map((c, i) => {
          const on = st.marked.includes(i);
          const k = KIND[c.kind];
          return (
            <button
              key={c.id}
              onClick={() => toggle(i)}
              aria-pressed={on}
              aria-label={`${c.word}: ${c.meaning}${on ? " (marcada)" : ""}`}
              className={`relative aspect-square rounded-[10px] border-2 p-1 flex flex-col items-center justify-center text-center overflow-hidden transition active:scale-95 ${
                lit.has(i) ? "border-sello bg-sol shadow-[2px_2px_0_var(--sello)]" : `border-ink ${k.bg}`
              }`}
            >
              {k.tag && <span className={`absolute top-1 right-1.5 font-mono font-bold text-ink/60 ${big ? "text-[0.68rem]" : "text-[0.55rem]"}`}>{k.tag}</span>}
              <span
                className={`font-display leading-[1.05] ${big ? "text-[clamp(1.05rem,5.2vw,1.45rem)]" : "text-[clamp(0.78rem,3.7vw,1.05rem)]"} ${on ? "opacity-45" : ""}`}
              >
                {c.word}
              </span>
              <span className={`mt-1 leading-tight text-ink/65 ${big ? "text-[0.78rem]" : "text-[0.6rem]"} ${on ? "opacity-45" : ""}`}>{c.meaning}</span>
              <AnimatePresence>
                {on && (
                  <motion.span
                    initial={{ scale: 2.2, opacity: 0, rotate: -40 }}
                    animate={{ scale: 1, opacity: 1, rotate: -14 }}
                    exit={{ scale: 0.6, opacity: 0 }}
                    transition={{ type: "spring", stiffness: 420, damping: 18 }}
                    className={`pointer-events-none absolute inset-[10%] rounded-full border-[3px] border-sello text-sello grid place-items-center font-display bg-sello/10 ${big ? "text-[2.4rem]" : "text-[1.5rem]"}`}
                    aria-hidden
                  >
                    ✓
                  </motion.span>
                )}
              </AnimatePresence>
            </button>
          );
        })}
      </div>

      <p className="text-[0.8rem] text-ink-soft -mt-2">
        Marcaste {st.marked.length}/{st.cells.length}
        {myLines > 0 && ` · ${myLines} ${myLines === 1 ? "línea" : "líneas"}`} · ≠ = allá se dice distinto · CAT = catalán de Barcelona
      </p>

      {notice && (
        <button onClick={() => setNotice(null)} className="w-full text-left rounded-xl border-2 border-ink bg-[#fdf3d8] p-3 text-[0.9rem] font-semibold">
          {notice}
        </button>
      )}

      <section className="label-card p-4 space-y-3" aria-label="Premios">
        <p className="label-mono text-ink-soft">Premios</p>
        <p className="text-[0.92rem]">
          <b>Línea</b> ({square ? "fila, columna o diagonal" : `una fila completa de ${st.cols}`}): +{st.points.line.toLocaleString("es-AR")} pts · <b>¡Bingo!</b> (las {st.cells.length}): +
          {st.points.full.toLocaleString("es-AR")} pts. Cuando cantes, ¡gritalo fuerte! 📣
        </p>
        <WinnerList title="🏁 Primeras líneas" list={st.winners.lines} />
        <WinnerList title="🏆 ¡Bingos!" list={st.winners.full} />
      </section>

      <AnimatePresence>
        {party && (
          <motion.button
            className="fixed inset-0 z-50 grid place-items-center bg-ink/70 p-6"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setParty(null)}
            aria-label="Cerrar festejo"
          >
            <motion.div
              initial={{ scale: 0.4, rotate: -20 }}
              animate={{ scale: 1, rotate: -6 }}
              transition={{ type: "spring", stiffness: 260, damping: 14 }}
              className="stamp bg-sol px-8 py-7 text-center"
            >
              <p className="font-display text-[3rem] leading-none text-sello">{party === "full" ? "¡BINGO!" : "¡LÍNEA!"}</p>
              <p className="mt-2 font-bold">+{(party === "full" ? st.points.full : st.points.line).toLocaleString("es-AR")} pts</p>
              <p className="mt-1 text-[0.95rem]">¡Gritalo fuerte para que te escuchen! 📣</p>
            </motion.div>
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}

function WinnerList({ title, list }: { title: string; list: Winner[] }) {
  return (
    <div>
      <p className="font-bold text-[0.92rem]">{title}</p>
      {list.length === 0 ? (
        <p className="text-[0.85rem] text-ink-soft">Nadie todavía.</p>
      ) : (
        <ol className="mt-1 space-y-0.5 text-[0.9rem]">
          {list.map((w, i) => (
            <li key={w.name + w.at}>
              {i + 1}. {w.name} <span className="font-mono text-[0.78rem] text-ink-soft">{formatTime(w.at)}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
