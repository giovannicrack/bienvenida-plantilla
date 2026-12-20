"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { AnimatePresence, motion } from "motion/react";
import type { PublicState } from "@/lib/types";
import { formatAgo, formatDuration, formatTime } from "@/lib/time";
import { Barcode, Postmark, WingedPackage } from "../postal";
import { useConfig } from "../config-context";
import { phaseOf } from "./use-tracker";
import { useNow } from "@/lib/client/hooks";

const TrackerMap = dynamic(() => import("./tracker-map").then((m) => m.TrackerMap), {
  ssr: false,
  loading: () => <div className="h-[310px] rounded-[16px] border-2 border-ink bg-celeste-2 animate-pulse" />,
});

export function TrackerView({ st, compact = false }: { st: PublicState; compact?: boolean }) {
  const now = useNow(st.now, st.clockRate || 0);
  return (
    <div className="space-y-5">
      {!compact && <ShippingLabel st={st} />}
      <StatusHero st={st} now={now} />
      <Countdown st={st} now={now} />
      <TrackerMap st={st} now={now} />
      <FlightStats st={st} now={now} />
      <Timeline st={st} />
    </div>
  );
}

function ShippingLabel({ st }: { st: PublicState }) {
  const c = useConfig();
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(st.trackingCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  }
  return (
    <section className="label-card p-4 pt-5 overflow-hidden" aria-label="Etiqueta de envío">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="label-mono text-ink-soft">N.º de seguimiento</p>
          <button onClick={copy} className="mt-1 font-mono text-[1rem] font-bold tracking-wider text-left min-h-[40px]" aria-label="Copiar código de seguimiento">
            {st.trackingCode} <span className="text-[0.75rem] font-sans font-semibold text-celeste">{copied ? "¡copiado!" : "copiar"}</span>
          </button>
        </div>
        <span className="label-mono shrink-0 rounded-md bg-sello px-2 py-1 text-card rotate-3">Frágil</span>
      </div>
      <Barcode value={st.trackingCode} height={38} className="mt-2 w-full opacity-90" />
      <div className="mt-3 grid grid-cols-2 gap-3 text-[0.9rem]">
        <div>
          <p className="label-mono text-ink-soft">Remitente</p>
          <p className="font-semibold">
            {c.pkg.originCity}, {c.pkg.originCountry}
          </p>
        </div>
        <div>
          <p className="label-mono text-ink-soft">Destinatario</p>
          <p className="font-semibold">{c.pkg.destinationCity}, Argentina</p>
        </div>
        <div className="col-span-2">
          <p className="label-mono text-ink-soft">Contenido</p>
          <p className="font-semibold">{c.pkg.contents}</p>
        </div>
        <div className="col-span-2">
          <p className="label-mono text-ink-soft">Transporte</p>
          <p className="font-semibold">
            {st.legs.map((l) => `${l.flightNumber} ${l.origin.iata}→${l.destination.iata}`).join(" · ")}
          </p>
        </div>
      </div>
    </section>
  );
}

function StatusHero({ st, now }: { st: PublicState; now: number | null }) {
  const phase = phaseOf(st.state);
  const fired = useRef(false);
  useEffect(() => {
    if (st.state !== "ARRIVED" || fired.current) return;
    fired.current = true;
    import("canvas-confetti").then(({ default: confetti }) => {
      const colors = ["#6cace4", "#ffffff", "#f5b321", "#d2452f"];
      const end = Date.now() + 2200;
      (function frame() {
        confetti({ particleCount: 6, angle: 60, spread: 70, origin: { x: 0 }, colors, disableForReducedMotion: true });
        confetti({ particleCount: 6, angle: 120, spread: 70, origin: { x: 1 }, colors, disableForReducedMotion: true });
        if (Date.now() < end) requestAnimationFrame(frame);
      })();
    });
  }, [st.state]);

  const lastAt = st.lastUpdate.at ? Date.parse(st.lastUpdate.at) : null;
  return (
    <section aria-live="polite" className="relative">
      <AnimatePresence mode="wait">
        <motion.div
          key={st.state}
          initial={{ opacity: 0, y: 16, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -10 }}
          transition={{ type: "spring", stiffness: 140, damping: 18 }}
          className={`relative rounded-[18px] border-2 border-ink p-5 overflow-hidden ${
            st.state === "ARRIVED" ? "bg-sol" : phase === "air" ? "bg-celeste" : phase === "road" ? "bg-[#cfe3b5]" : "bg-card"
          }`}
        >
          <div className="flex items-start gap-3">
            <div className="shrink-0 -ml-1">
              <WingedPackage size={64} flap={phase === "air" || phase === "road"} className={phase === "air" ? "anim-float" : ""} />
            </div>
            <div className="min-w-0">
              <p className="label-mono text-ink/70">Estado actual</p>
              <h2 className="font-display text-[1.9rem] leading-[1.02]">{st.headline}</h2>
            </div>
          </div>
          <p className="mt-3 text-[1.08rem] font-semibold leading-snug">{st.detail}</p>
          {st.hype && <p className="mt-2 text-[0.98rem]">{st.hype}</p>}
          {st.state === "ARRIVED" && (
            <div className="absolute -right-6 -bottom-3 rotate-[-12deg] opacity-90">
              <Postmark center="ENTREGADO" size={84} />
            </div>
          )}
          {st.estimated && (
            <p className="mt-3 label-mono text-ink/70">Estimado según el horario programado</p>
          )}
        </motion.div>
      </AnimatePresence>

      {st.message && (
        <motion.div
          key={st.message.at}
          initial={{ opacity: 0, x: -12 }}
          animate={{ opacity: 1, x: 0 }}
          className="mt-3 relative rounded-2xl rounded-tl-sm bg-card border-2 border-ink px-4 py-3 shadow-[3px_3px_0_var(--ink)]"
        >
          <p className="label-mono text-ink-soft">Mensaje del repartidor</p>
          <p className="mt-0.5 text-[1.05rem] font-semibold">{st.message.text}</p>
          {now !== null && <p className="text-[0.78rem] text-ink-soft mt-0.5">{formatAgo(now - Date.parse(st.message.at))}</p>}
        </motion.div>
      )}
      {st.issue && (
        <p role="status" className="mt-3 rounded-xl border-2 border-sello bg-sello/10 px-4 py-3 font-semibold text-sello">
          {st.issue}
        </p>
      )}
      {st.lastUpdate.stale && lastAt !== null && now !== null && (
        <p className="mt-2 text-[0.8rem] text-ink-soft">Última actualización del vuelo {formatAgo(now - lastAt)}</p>
      )}
    </section>
  );
}

function Countdown({ st, now }: { st: PublicState; now: number | null }) {
  const c = useConfig();
  const dest = c.event.arrivalLabel;
  const phase = phaseOf(st.state);
  let label = `Llega a ${dest} en`;
  let target = st.eta.venue ? Date.parse(st.eta.venue) : null;
  let sub: string | null = st.eta.landing ? `Aterriza ~${formatTime(st.eta.landing)}` : null;
  if (phase === "origin") {
    label = "Despega en";
    target = Date.parse(st.legs[0].departure);
    sub = `Aterriza ~${formatTime(st.eta.landing)} · Llega a ${dest} ~${formatTime(st.eta.venue)}`;
  } else if (phase === "air" || phase === "connection") {
    label = "Aterriza en";
    target = st.eta.landing ? Date.parse(st.eta.landing) : null;
    sub = `Llega a ${dest} ~${formatTime(st.eta.venue)}`;
  } else if (phase === "landed" || phase === "road") {
    sub = null;
  }
  if (st.state === "ARRIVED") {
    return (
      <section className="rounded-[18px] bg-ink text-card p-5 text-center">
        <p className="label-mono text-card/70">Entregado</p>
        <p className="font-display text-[2.2rem] leading-none mt-1">¡Llegó! 🎉</p>
        {st.eta.venue && <p className="mt-2 text-card/80">a las {formatTime(st.eta.venue)}</p>}
      </section>
    );
  }
  const ms = target !== null && now !== null ? target - now : null;
  const parts = ms !== null ? split(Math.max(0, ms)) : null;
  return (
    <section className="rounded-[18px] bg-ink text-card p-5" aria-label={label}>
      <div className="flex items-baseline justify-between gap-2">
        <p className="label-mono text-card/70">{label}</p>
        {target !== null && <p className="font-mono text-sol font-bold text-[1.05rem]">{formatTime(target)} h</p>}
      </div>
      <div className="mt-2 flex items-end gap-1.5 font-mono tabular-nums" aria-live="off">
        {parts ? (
          <>
            {parts.d > 0 && <Unit v={parts.d} u="d" />}
            <Unit v={parts.h} u="h" />
            <Unit v={parts.m} u="min" />
            <Unit v={parts.s} u="s" dim />
          </>
        ) : (
          <span className="text-[2rem]">--:--</span>
        )}
      </div>
      {ms !== null && ms <= 0 && <p className="mt-1 text-card/80 text-[0.9rem]">¡En cualquier momento!</p>}
      {sub && <p className="mt-2 text-card/75 text-[0.9rem]">{sub}</p>}
      {ms !== null && ms > 0 && <p className="sr-only">Faltan {formatDuration(ms)}</p>}
    </section>
  );
}

function Unit({ v, u, dim }: { v: number; u: string; dim?: boolean }) {
  return (
    <span className={`flex items-baseline gap-0.5 ${dim ? "opacity-60" : ""}`}>
      <span className="text-[2.3rem] leading-none font-bold">{String(v).padStart(2, "0")}</span>
      <span className="text-[0.75rem] mr-1">{u}</span>
    </span>
  );
}

function split(ms: number) {
  const s = Math.floor(ms / 1000);
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
}

function FlightStats({ st, now }: { st: PublicState; now: number | null }) {
  if (phaseOf(st.state) !== "air") return null;
  const leg = st.legs[st.activeLeg];
  const pos = leg.position;
  const remaining = now !== null ? Date.parse(leg.arrival) - now : null;
  const stats = [
    { k: "Altitud", v: pos?.altitudeFt ? `${Math.round(pos.altitudeFt * 0.3048).toLocaleString("es-AR")} m` : "—" },
    { k: "Velocidad", v: pos?.groundspeedKt ? `${Math.round(pos.groundspeedKt * 1.852)} km/h` : "—" },
    { k: "Falta", v: remaining !== null ? formatDuration(Math.max(0, remaining)) : "—" },
  ];
  return (
    <section className="grid grid-cols-3 gap-2" aria-label="Datos del vuelo">
      {stats.map((s) => (
        <div key={s.k} className="label-card p-3 text-center">
          <p className="label-mono text-ink-soft">{s.k}</p>
          <p className="font-mono font-bold text-[0.95rem] mt-1">{s.v}</p>
        </div>
      ))}
      {pos?.estimated && <p className="col-span-3 text-[0.78rem] text-ink-soft">Posición estimada (sobre el océano no hay antenas).</p>}
    </section>
  );
}

function Timeline({ st }: { st: PublicState }) {
  return (
    <section aria-label="Línea de tiempo del envío" className="label-card p-5">
      <p className="label-mono text-ink-soft mb-3">Historial del envío</p>
      <ol className="relative">
        {st.timeline.map((t, i) => {
          const last = i === st.timeline.length - 1;
          return (
            <li key={`${t.state}-${i}`} className="relative grid grid-cols-[28px_1fr] gap-3 pb-5 last:pb-0">
              {!last && (
                <span
                  aria-hidden
                  className={`absolute left-[13px] top-7 bottom-0 w-[2px] ${t.status === "done" ? "bg-ink" : "bg-ink/15"}`}
                />
              )}
              <span className="relative mt-0.5 grid place-items-center">
                {t.status === "done" && (
                  <span className="grid place-items-center w-7 h-7 rounded-full bg-ink text-card text-[0.8rem]">✓</span>
                )}
                {t.status === "current" && <span className="pulse-dot block w-7 h-7 rounded-full bg-sello border-2 border-ink" />}
                {t.status === "upcoming" && <span className="block w-7 h-7 rounded-full border-2 border-dashed border-ink/30 bg-card" />}
              </span>
              <div className={t.status === "upcoming" ? "opacity-45" : ""}>
                <div className="flex items-baseline justify-between gap-2">
                  <p className={`font-bold leading-tight ${t.status === "current" ? "text-[1.08rem]" : ""}`}>{t.title}</p>
                  {t.at && <span className="font-mono text-[0.75rem] text-ink-soft shrink-0">{formatTime(t.at)}</span>}
                </div>
                {t.status !== "upcoming" && <p className="text-[0.9rem] text-ink-soft leading-snug mt-0.5">{t.detail}</p>}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
