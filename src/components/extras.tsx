"use client";

import { useState } from "react";
import { motion } from "motion/react";
import { usePoll } from "@/lib/client/hooks";
import { useConfig } from "./config-context";
import { AirmailBand, Postmark, SectionTitle, Spinner } from "./postal";
import { WallBoard, type WallMessage } from "./wall";

// ---------------------------------------------------------------------------
// Fotos (Drive)
// ---------------------------------------------------------------------------
export function Fotos() {
  const { data, error } = usePoll<{ url: string | null; qrSvg: string | null }>("/api/fotos", 60000);
  if (!data) return error ? <p className="text-sello font-semibold">{error.message}</p> : <Spinner label="Revelando" />;
  return (
    <div className="space-y-5">
      <SectionTitle kicker="Fotos" title="Subí tus fotos" />
      <p className="text-ink-soft -mt-2">Subí las fotos de hoy o fotos viejas. Todas van a la misma carpeta compartida.</p>
      {data.url ? (
        <>
          <a href={data.url} target="_blank" rel="noopener noreferrer" className="btn btn-sello w-full text-lg min-h-[64px]">
            📸 Abrir la carpeta de fotos
          </a>
          <div className="label-card p-5 text-center">
            <p className="label-mono text-ink-soft">Escaneá en la fiesta</p>
            {data.qrSvg && (
              <div
                className="mx-auto mt-3 w-[230px] max-w-full aspect-square"
                role="img"
                aria-label="Código QR de la carpeta de fotos"
                // SVG generado por nuestro servidor (librería qrcode), no es texto de usuarios
                dangerouslySetInnerHTML={{ __html: data.qrSvg }}
              />
            )}
          </div>
        </>
      ) : (
        <div className="rounded-[18px] border-2 border-dashed border-ink/40 p-8 text-center">
          <p className="font-display text-[2rem]">Muy pronto</p>
          <p className="text-ink-soft mt-1">Estamos preparando la carpeta.</p>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Ranking
// ---------------------------------------------------------------------------
interface Row {
  guest_id: string;
  name: string;
  quiz: number;
  predictions: number;
  bingo: number;
  total: number;
}

export function Ranking() {
  const { quizEnabled } = useConfig();
  const { data, error } = usePoll<{ ranking: Row[]; me: string | null }>("/api/ranking", 10000);
  if (!data) return error ? <p className="text-sello font-semibold">{error.message}</p> : <Spinner label="Contando puntos" />;
  const [first, second, third] = data.ranking;
  const podium = [
    { r: second, place: 2, h: "h-24", bg: "bg-celeste" },
    { r: first, place: 1, h: "h-32", bg: "bg-sol" },
    { r: third, place: 3, h: "h-16", bg: "bg-[#f3c7bd]" },
  ];
  return (
    <div className="space-y-6">
      <SectionTitle kicker={quizEnabled ? "Quiz + predicciones + bingo" : "Predicciones + bingo"} title="Ranking" />
      {data.ranking.length === 0 ? (
        <p className="text-ink-soft">
          Todavía nadie sumó puntos. {quizEnabled ? "¡Jugá el quiz, votá predicciones y cantá bingo!" : "¡Votá predicciones y cantá bingo!"}
        </p>
      ) : (
        <>
          <div className="grid grid-cols-3 items-end gap-2 pt-8" aria-label="Podio">
            {podium.map(({ r, place, h, bg }, i) => (
              <motion.div
                key={place}
                initial={{ opacity: 0, y: 30 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.15 * i, type: "spring", stiffness: 120 }}
                className="text-center"
              >
                {r ? (
                  <>
                    <p className="font-bold leading-tight text-[0.95rem] line-clamp-2">{r.name}</p>
                    <p className="font-mono text-[0.8rem] text-ink-soft">{r.total.toLocaleString("es-AR")}</p>
                  </>
                ) : (
                  <p className="text-ink-soft">—</p>
                )}
                <div className={`${h} ${bg} mt-2 rounded-t-xl border-2 border-ink grid place-items-center font-display text-[2rem]`}>{place}</div>
              </motion.div>
            ))}
          </div>
          <ol className="label-card divide-y-2 divide-dashed divide-ink/10 px-4 py-2">
            {data.ranking.map((r, i) => (
              <li key={r.guest_id} className={`flex items-center gap-3 py-3 ${r.guest_id === data.me ? "font-bold" : ""}`}>
                <span className="w-8 font-mono text-ink-soft">{i + 1}.</span>
                <span className="flex-1 truncate">
                  {r.name} {r.guest_id === data.me && <span className="text-sello">(vos)</span>}
                </span>
                <span className="font-mono text-[0.9rem] tabular-nums">{r.total.toLocaleString("es-AR")}</span>
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Muro "para ella" (público una vez revelado)
// ---------------------------------------------------------------------------
export function ParaElla() {
  const c = useConfig();
  // El link que copia el admin trae ?k=… (permite verlo sin registrarse). Un invitado
  // aprobado lo ve igual con su sesión.
  const [url] = useState(() => {
    const k = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("k");
    return k ? `/api/wall?k=${encodeURIComponent(k)}` : "/api/wall";
  });
  const { data, error } = usePoll<{ revealed: boolean; count: number | null; messages: WallMessage[] | null; honoree?: string }>(url, 60000);
  return (
    <main className="min-h-dvh">
      <AirmailBand />
      <div className="mx-auto max-w-3xl px-4 py-8">
        <header className="relative">
          <p className="label-mono text-ink-soft">Correo de abrazos · entrega especial</p>
          <h1 className="font-display text-[2.6rem] leading-[1.02] mt-1">
            Para {data?.honoree ?? c.name}, <span className="text-sello">con amor</span>
          </h1>
          <Postmark className="absolute -top-4 right-0 rotate-[-10deg] hidden sm:block" size={90} center="BIENVENIDA" />
        </header>
        <div className="mt-8">
          {!data ? (
            error ? <p className="text-sello font-semibold">{error.message}</p> : <Spinner label="Abriendo cartas" />
          ) : !data.revealed || !data.messages ? (
            <div className="rounded-[18px] border-2 border-dashed border-ink/40 p-10 text-center">
              <p className="font-display text-[2rem]">Todavía es secreto 🤫</p>
              <p className="text-ink-soft mt-2">{data.count ? `Hay ${data.count} mensajes esperando.` : "Los mensajes se revelan en la fiesta."}</p>
            </div>
          ) : (
            <WallBoard messages={data.messages} />
          )}
        </div>
      </div>
    </main>
  );
}
