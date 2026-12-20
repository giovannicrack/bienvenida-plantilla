"use client";

import { useState } from "react";
import { motion } from "motion/react";
import { api } from "@/lib/client/api";
import { usePoll } from "@/lib/client/hooks";
import { SectionTitle, Spinner } from "./postal";
import { useGuest } from "./guest-shell";

interface Item {
  id: string;
  question: string;
  options: { id: string; label: string }[];
  points: number;
  status: "open" | "closed" | "resolved";
  correct_option: string | null;
  counts: Record<string, number>;
  mine: { option_id: string; comment: string | null } | null;
  feed: { guestId: string; name: string; option: string; comment: string | null; at: string }[];
}

export function Predictions() {
  const { data, setData, error } = usePoll<{ items: Item[]; me: string | null }>("/api/predictions", 20000);
  if (!data) return error ? <p className="text-sello font-semibold">{error.message}</p> : <Spinner label="Juntando apuestas" />;
  return (
    <div className="space-y-5">
      <SectionTitle kicker="Predicciones · sumá puntos" title="¿Qué va a pasar?" />
      <p className="text-ink-soft -mt-2">Votá cuando quieras y dejá un comentario cortito. Cuando se resuelva, los que acertaron suman puntos al ranking.</p>
      {data.items.map((it) => (
        <PredictionCard key={it.id} it={it} onUpdate={(items) => setData({ ...data, items })} />
      ))}
    </div>
  );
}

function PredictionCard({ it, onUpdate }: { it: Item; onUpdate: (items: Item[]) => void }) {
  const { guest } = useGuest();
  const [comment, setComment] = useState(it.mine?.comment ?? "");
  const [pending, setPending] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const total = Object.values(it.counts).reduce((a, b) => a + b, 0);
  const open = it.status === "open" && Boolean(guest);
  const label = (id: string) => it.options.find((o) => o.id === id)?.label ?? id;

  async function vote(optionId: string, withComment = comment) {
    setPending(optionId);
    setErr(null);
    try {
      const r = await api<{ items: Item[] }>("/api/predictions", { body: { itemId: it.id, optionId, comment: withComment || null } });
      onUpdate(r.items);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setPending(null);
    }
  }

  const feed = showAll ? it.feed : it.feed.slice(0, 6);
  return (
    <section className="label-card p-5" aria-label={it.question}>
      <div className="flex items-start justify-between gap-2">
        <h2 className="font-display text-[1.4rem] leading-tight">{it.question}</h2>
        <span className="label-mono shrink-0 rounded-md bg-ink text-card px-2 py-1">+{it.points}</span>
      </div>
      {it.status === "resolved" && (
        <p className="mt-2 inline-block rounded-lg bg-yerba text-card px-3 py-1 font-bold">
          Resultado: {label(it.correct_option ?? "")} {it.mine?.option_id === it.correct_option ? "· ¡acertaste! 🎯" : ""}
        </p>
      )}
      {it.status === "closed" && <p className="mt-2 label-mono text-ink-soft">Votación cerrada</p>}

      <div className="mt-4 space-y-2">
        {it.options.map((o) => {
          const n = it.counts[o.id] ?? 0;
          const pct = total ? Math.round((n / total) * 100) : 0;
          const mine = it.mine?.option_id === o.id;
          const win = it.status === "resolved" && it.correct_option === o.id;
          return (
            <button
              key={o.id}
              disabled={!open || pending !== null}
              onClick={() => vote(o.id)}
              aria-pressed={mine}
              className={`relative w-full overflow-hidden rounded-xl border-2 text-left min-h-[52px] px-4 py-2 transition ${
                mine ? "border-ink shadow-[3px_3px_0_var(--ink)]" : "border-ink/30"
              } ${win ? "ring-4 ring-yerba/40" : ""} disabled:cursor-default`}
            >
              <motion.span
                aria-hidden
                className={`absolute inset-y-0 left-0 ${mine ? "bg-sol" : "bg-celeste-2"}`}
                initial={false}
                animate={{ width: `${pct}%` }}
                transition={{ type: "spring", stiffness: 90, damping: 18 }}
              />
              <span className="relative flex items-center justify-between gap-3 font-bold">
                <span>
                  {o.label} {mine && <span className="text-[0.8rem] font-semibold">· tu voto</span>}
                </span>
                <span className="font-mono text-[0.85rem]">
                  {n} · {pct}%
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {open && it.mine && (
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            vote(it.mine!.option_id, comment);
          }}
        >
          <label className="sr-only" htmlFor={`c-${it.id}`}>
            Comentario
          </label>
          <input
            id={`c-${it.id}`}
            className="field min-h-[48px] py-2"
            maxLength={80}
            placeholder="Comentario (opcional, 1 línea)"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
          <button className="btn btn-ink px-4 min-h-[48px]" disabled={pending !== null}>
            Mandar
          </button>
        </form>
      )}
      {!it.mine && open && <p className="mt-2 text-[0.85rem] text-ink-soft">Tocá una opción para votar.</p>}
      {err && <p className="mt-2 text-sello font-semibold text-[0.9rem]">{err}</p>}

      {it.feed.length > 0 && (
        <ul className="mt-4 space-y-2" aria-label="Lo que dicen los demás">
          {feed.map((f) => (
            <li key={f.guestId} className="flex gap-2 items-start">
              <span className="grid place-items-center shrink-0 w-8 h-8 rounded-full bg-ink text-card text-[0.8rem] font-bold" aria-hidden>
                {f.name.charAt(0).toUpperCase()}
              </span>
              <div className="rounded-2xl rounded-tl-sm bg-paper px-3 py-2 text-[0.92rem] leading-snug">
                <b>{f.name}</b>: <span className="text-ink-soft">{label(f.option).toLowerCase()}</span>
                {f.comment && <span className="block">“{f.comment}”</span>}
              </div>
            </li>
          ))}
          {it.feed.length > 6 && (
            <li>
              <button className="text-[0.9rem] underline underline-offset-4 min-h-[40px]" onClick={() => setShowAll(!showAll)}>
                {showAll ? "Ver menos" : `Ver los ${it.feed.length}`}
              </button>
            </li>
          )}
        </ul>
      )}
    </section>
  );
}
