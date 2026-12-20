"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { api } from "@/lib/client/api";
import { SectionTitle, Spinner } from "./postal";

interface QuizState {
  title: string;
  open: boolean;
  total: number;
  secondsPerQuestion: number;
  attempt: { index: number; score: number; correct: number; finished: boolean } | null;
  question: { index: number; q: string; options: string[]; started: boolean; remainingMs: number } | null;
}

interface AnswerResult {
  correct: boolean;
  correctIndex: number;
  points: number;
  score: number;
  finished: boolean;
  timedOut: boolean;
}

const COLORS = [
  { bg: "bg-sello", text: "text-card", shape: "▲" },
  { bg: "bg-celeste", text: "text-ink", shape: "◆" },
  { bg: "bg-sol", text: "text-ink", shape: "●" },
  { bg: "bg-yerba", text: "text-card", shape: "■" },
];

export function Quiz() {
  const [st, setSt] = useState<QuizState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<(AnswerResult & { chosen: number | null }) | null>(null);
  const [deadline, setDeadline] = useState<number | null>(null);
  const [left, setLeft] = useState(1);
  const answering = useRef(false);

  // El cronómetro local se sincroniza con lo que dice el servidor cada vez que llega estado.
  const apply = useCallback((s: QuizState) => {
    setSt(s);
    setDeadline(s.question?.started ? performance.now() + s.question.remainingMs : null);
  }, []);

  const load = useCallback(async () => {
    try {
      apply(await api<QuizState>("/api/quiz"));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [apply]);

  useEffect(() => {
    let alive = true;
    api<QuizState>("/api/quiz")
      .then((s) => alive && apply(s))
      .catch((e) => alive && setError((e as Error).message));
    return () => {
      alive = false;
    };
  }, [apply]);

  const answer = useCallback(
    async (option: number | null) => {
      if (!st?.question || answering.current) return;
      answering.current = true;
      setBusy(true);
      try {
        const r = await api<{ result: AnswerResult; state: QuizState }>("/api/quiz", {
          body: { op: "answer", index: st.question.index, option },
        });
        setFeedback({ ...r.result, chosen: option });
        if (navigator.vibrate) navigator.vibrate(r.result.correct ? 40 : [60, 40, 60]);
        setTimeout(async () => {
          setFeedback(null);
          if (r.result.finished) apply(r.state);
          else apply(await api<QuizState>("/api/quiz", { body: { op: "begin" } }));
          answering.current = false;
          setBusy(false);
        }, 1700);
      } catch (e) {
        setError((e as Error).message);
        answering.current = false;
        setBusy(false);
        load();
      }
    },
    [st, load, apply],
  );

  useEffect(() => {
    if (deadline === null || feedback) return;
    const total = (st?.secondsPerQuestion ?? 20) * 1000;
    const id = setInterval(() => {
      const ms = deadline - performance.now();
      setLeft(Math.max(0, ms / total));
      if (ms <= 0) {
        clearInterval(id);
        answer(null);
      }
    }, 100);
    return () => clearInterval(id);
  }, [deadline, feedback, st?.secondsPerQuestion, answer]);

  async function start() {
    setBusy(true);
    setError(null);
    try {
      apply(await api<QuizState>("/api/quiz", { body: { op: "start" } }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function resume() {
    setBusy(true);
    try {
      apply(await api<QuizState>("/api/quiz", { body: { op: "begin" } }));
    } finally {
      setBusy(false);
    }
  }

  if (!st)
    return error ? (
      <div className="space-y-4">
        <SectionTitle kicker="Quiz" title="¿Cuánto cambió?" />
        <p className="text-ink-soft">{error}</p>
        <Link href="/ranking" className="btn btn-ink w-full">
          Ver el ranking 🏆
        </Link>
      </div>
    ) : (
      <Spinner label="Barajando preguntas" />
    );

  // Terminado
  if (st.attempt?.finished) {
    return (
      <div className="space-y-5">
        <SectionTitle kicker="Quiz" title={st.title} />
        <motion.div
          initial={{ scale: 0.9, opacity: 0, rotate: -2 }}
          animate={{ scale: 1, opacity: 1, rotate: 0 }}
          className="rounded-[20px] border-2 border-ink bg-sol p-6 text-center shadow-[5px_5px_0_var(--ink)]"
        >
          <p className="label-mono">Tu puntaje</p>
          <p className="font-display text-[3.4rem] leading-none mt-2">{st.attempt.score.toLocaleString("es-AR")}</p>
          <p className="mt-2 font-semibold">
            {st.attempt.correct} de {st.total} correctas
          </p>
        </motion.div>
        <Link href="/ranking" className="btn btn-ink w-full text-lg">
          Ver el ranking 🏆
        </Link>
        <p className="text-center text-ink-soft text-[0.9rem]">Se juega una sola vez. ¡Gracias por jugar!</p>
      </div>
    );
  }

  // Intro
  if (!st.attempt || (!st.question?.started && st.attempt.index === 0)) {
    return (
      <div className="space-y-5">
        <SectionTitle kicker="Quiz · una sola vez" title={st.title} />
        <div className="label-card p-5 space-y-3">
          <p className="text-[1.05rem]">
            <b>{st.total} preguntas</b>, <b>{st.secondsPerQuestion} segundos</b> cada una.
          </p>
          <p className="text-ink-soft">Acertar suma 500 puntos, y hasta 500 más si respondés rápido. Se juega una sola vez: concentrate 😤</p>
          <div className="grid grid-cols-4 gap-2 pt-1" aria-hidden>
            {COLORS.map((c, i) => (
              <div key={i} className={`${c.bg} ${c.text} h-12 rounded-xl border-2 border-ink grid place-items-center text-xl`}>
                {c.shape}
              </div>
            ))}
          </div>
        </div>
        {!st.open ? (
          <p className="rounded-xl border-2 border-ink bg-card p-4 font-semibold text-center">El quiz está cerrado por ahora. ¡Volvé más tarde!</p>
        ) : (
          <button onClick={st.attempt ? resume : start} disabled={busy} className="btn btn-sello w-full text-xl min-h-[60px]">
            ¡Jugar!
          </button>
        )}
        {error && <p className="text-sello font-semibold">{error}</p>}
      </div>
    );
  }

  // Pausado a mitad (volvió a entrar)
  if (st.question && !st.question.started) {
    return (
      <div className="space-y-5">
        <SectionTitle kicker={`Pregunta ${st.question.index + 1} de ${st.total}`} title="¿Seguimos?" />
        <p className="text-ink-soft">Llevás {st.attempt.score.toLocaleString("es-AR")} puntos.</p>
        <button onClick={resume} disabled={busy} className="btn btn-sello w-full text-xl min-h-[60px]">
          Siguiente pregunta →
        </button>
      </div>
    );
  }

  const q = st.question!;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="label-mono text-ink-soft">
          Pregunta {q.index + 1}/{st.total}
        </p>
        <p className="font-mono font-bold">{st.attempt.score.toLocaleString("es-AR")} pts</p>
      </div>
      <div className="h-3 rounded-full bg-ink/10 overflow-hidden border-2 border-ink" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(left * 100)} aria-label="Tiempo restante">
        <div className={`h-full transition-[width] duration-100 ease-linear ${left < 0.25 ? "bg-sello" : "bg-sol"}`} style={{ width: `${left * 100}%` }} />
      </div>
      <AnimatePresence mode="wait">
        <motion.h2
          key={q.index}
          initial={{ opacity: 0, x: 30 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -30 }}
          className="font-display text-[1.75rem] leading-[1.1] min-h-[4.2rem]"
        >
          {q.q}
        </motion.h2>
      </AnimatePresence>
      <div className="grid grid-cols-1 gap-3">
        {q.options.map((opt, i) => {
          const c = COLORS[i % 4];
          const isCorrect = feedback && feedback.correctIndex === i;
          const isWrongPick = feedback && feedback.chosen === i && !feedback.correct;
          return (
            <motion.button
              key={`${q.index}-${i}`}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: feedback && !isCorrect && !isWrongPick ? 0.35 : 1, y: 0, scale: isCorrect ? 1.03 : 1 }}
              transition={{ delay: feedback ? 0 : 0.06 * i }}
              disabled={busy || Boolean(feedback)}
              onClick={() => answer(i)}
              className={`${c.bg} ${c.text} ${isWrongPick ? "anim-shake" : ""} relative min-h-[64px] rounded-2xl border-2 border-ink px-4 py-3 text-left text-[1.08rem] font-bold shadow-[4px_4px_0_var(--ink)] active:translate-x-[3px] active:translate-y-[3px] active:shadow-none flex items-center gap-3`}
            >
              <span className="text-xl w-6 text-center" aria-hidden>
                {c.shape}
              </span>
              <span className="flex-1">{opt}</span>
              {isCorrect && <span aria-label="correcta">✅</span>}
              {isWrongPick && <span aria-label="incorrecta">❌</span>}
            </motion.button>
          );
        })}
      </div>
      <AnimatePresence>
        {feedback && (
          <motion.div
            initial={{ scale: 0.5, opacity: 0, rotate: -8 }}
            animate={{ scale: 1, opacity: 1, rotate: feedback.correct ? -4 : 3 }}
            exit={{ opacity: 0 }}
            className={`fixed left-1/2 top-[32%] z-50 -translate-x-1/2 rounded-2xl border-[3px] border-ink px-6 py-4 text-center shadow-[6px_6px_0_var(--ink)] ${
              feedback.correct ? "bg-sol" : "bg-card"
            }`}
            role="status"
          >
            <p className="font-display text-[2rem] leading-none">{feedback.correct ? "¡Bien!" : feedback.timedOut || feedback.chosen === null ? "¡Tiempo!" : "Nooo"}</p>
            <p className="font-mono font-bold mt-1">{feedback.correct ? `+${feedback.points}` : "+0"}</p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
