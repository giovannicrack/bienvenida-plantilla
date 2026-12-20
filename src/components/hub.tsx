"use client";

import Link from "next/link";
import { useState } from "react";
import { motion } from "motion/react";
import { useConfig } from "./config-context";
import { InstallPrompt } from "./install-prompt";
import { useGuest } from "./guest-shell";
import { useTracker, phaseOf } from "./tracker/use-tracker";
import { api } from "@/lib/client/api";
import { useNow } from "@/lib/client/hooks";
import { formatDuration, formatTime } from "@/lib/time";
import { WingedPackage } from "./postal";

const RSVP = [
  { v: "yes" as const, label: "Voy 🙌" },
  { v: "maybe" as const, label: "Capaz 🤔" },
  { v: "no" as const, label: "No puedo 😢" },
];

const TILES: { href: string; title: string; sub: string; bg: string; rot: string; wide?: boolean }[] = [
  { href: "/bingo", title: "Bingo gallego 🇪🇸", sub: "Marcá cada «vale», «tío» y «guay» que diga", bg: "bg-sello text-card", rot: "-rotate-[0.5deg]", wide: true },
  { href: "/tracker", title: "Seguí el paquete", sub: "Mapa en vivo", bg: "bg-celeste", rot: "-rotate-1" },
  { href: "/quiz", title: "Quiz", sub: "¿Cuánto cambió?", bg: "bg-sol", rot: "rotate-1" },
  { href: "/predicciones", title: "Predicciones", sub: "¿Llora o no llora?", bg: "bg-card", rot: "rotate-[0.6deg]" },
  { href: "/muro", title: "Muro", sub: "Dejale un mensaje", bg: "bg-[#f3c7bd]", rot: "-rotate-[0.8deg]" },
  { href: "/fotos", title: "Fotos", sub: "Subí las tuyas", bg: "bg-[#cfe3b5]", rot: "rotate-1" },
  { href: "/ranking", title: "Ranking", sub: "Podio general", bg: "bg-card", rot: "-rotate-1" },
];

/** Tiles visibles: sin el quiz si está apagado; si queda un número impar de chicos, el último va ancho. */
function visibleTiles(quizEnabled: boolean) {
  const list = TILES.filter((t) => t.href !== "/quiz" || quizEnabled).map((t) => ({ ...t }));
  const small = list.filter((t) => !t.wide);
  if (small.length % 2 === 1) small[small.length - 1].wide = true;
  return list;
}

export function Hub() {
  const c = useConfig();
  const tiles = visibleTiles(c.quizEnabled);
  const { guest, recuerdo, details, setGuest } = useGuest();
  const { data: st } = useTracker();
  const now = useNow(st?.now, st?.clockRate ?? 1);
  const [saving, setSaving] = useState(false);

  async function rsvp(v: "yes" | "maybe" | "no") {
    if (!guest) return;
    setSaving(true);
    try {
      const r = await api<{ guest: typeof guest }>("/api/guest", { method: "PATCH", body: { rsvp: v } });
      if (r.guest) setGuest(r.guest);
    } finally {
      setSaving(false);
    }
  }

  const phase = st ? phaseOf(st.state) : null;
  const target = st
    ? phase === "origin"
      ? Date.parse(st.legs[0].departure)
      : phase === "air" || phase === "connection"
        ? Date.parse(st.eta.landing ?? st.now)
        : st.eta.venue
          ? Date.parse(st.eta.venue)
          : null
    : null;
  const targetLabel = phase === "origin" ? "despega" : phase === "air" || phase === "connection" ? "aterriza" : "llega";

  return (
    <div className="space-y-6 pb-4">
      <header>
        <p className="label-mono text-ink-soft">{recuerdo ? "Modo recuerdo" : `${c.event.weekdayLabel} · ${c.event.timeShort}`}</p>
        <h1 className="font-display text-[2.4rem] leading-[1.02] mt-1">
          {guest ? (
            <>
              ¡Hola, <span className="text-sello">{guest.first_name}</span>!
            </>
          ) : (
            <>La bienvenida de {c.name}</>
          )}
        </h1>
      </header>

      {/* Tracker mini */}
      <Link href="/tracker" className="block group" aria-label="Ir al tracker">
        <motion.section
          whileTap={{ scale: 0.98 }}
          className="relative rounded-[18px] border-2 border-ink bg-ink text-card p-5 overflow-hidden shadow-[5px_5px_0_var(--sello)]"
        >
          <div className="absolute -right-3 -top-2 opacity-95">
            <WingedPackage size={78} flap={phase === "air"} className="anim-float" />
          </div>
          <p className="label-mono text-card/70">Seguimiento en vivo</p>
          <p className="font-display text-[1.7rem] leading-tight mt-1 pr-16">{st?.headline ?? "Cargando…"}</p>
          <p className="text-card/85 mt-1 pr-10">{st?.detail}</p>
          {st && st.state !== "ARRIVED" && target !== null && now !== null && (
            <p className="mt-3 font-mono text-sol font-bold">
              {targetLabel} ~{formatTime(target)} · faltan {formatDuration(Math.max(0, target - now))}
            </p>
          )}
          {st && (
            <div className="mt-4 h-2 rounded-full bg-card/20 overflow-hidden" aria-hidden>
              <div
                className="h-full bg-sol transition-all duration-700"
                style={{ width: `${Math.round(((st.timeline.findIndex((t) => t.status === "current") + 1) / st.timeline.length) * 100)}%` }}
              />
            </div>
          )}
          <p className="mt-3 text-[0.9rem] font-semibold underline underline-offset-4 decoration-sol">Ver mapa en vivo →</p>
        </motion.section>
      </Link>

      {guest && !recuerdo && (
        <section aria-label="Confirmación de asistencia">
          <p className="label-mono text-ink-soft">Tu respuesta</p>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {RSVP.map((o) => (
              <button
                key={o.v}
                disabled={saving}
                onClick={() => rsvp(o.v)}
                aria-pressed={guest.rsvp === o.v}
                className={`min-h-[52px] rounded-xl border-2 border-ink font-bold text-[0.95rem] transition ${
                  guest.rsvp === o.v ? "bg-sol shadow-[3px_3px_0_var(--ink)]" : "bg-card text-ink-soft"
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>
        </section>
      )}

      <InstallPrompt />

      <section className="grid grid-cols-2 gap-3" aria-label="Actividades">
        {tiles.map((t, i) => (
          <motion.div key={t.href} className={t.wide ? "col-span-2" : ""} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 * i }}>
            <Link
              href={t.href}
              className={`block h-full rounded-[16px] border-2 border-ink p-4 min-h-[112px] shadow-[3px_3px_0_var(--ink)] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none transition ${t.bg} ${t.rot}`}
            >
              <p className={`font-display leading-tight break-words ${t.wide ? "text-[1.35rem]" : "text-[clamp(1.02rem,4.6vw,1.35rem)]"}`}>{t.title}</p>
              <p className={`text-[0.88rem] mt-1 ${t.wide ? "opacity-85" : "text-ink/75"}`}>{t.sub}</p>
            </Link>
          </motion.div>
        ))}
      </section>

      {details && (
      <section className="label-card p-5" aria-label="Datos de la fiesta">
        <p className="label-mono text-ink-soft">La fiesta</p>
        <p className="font-display text-[1.4rem] mt-1 leading-tight">{details.venueName}</p>
        <p className="text-ink-soft">{details.address}</p>
        <p className="mt-2 font-semibold">
          {cap(c.event.weekdayLabel)} · {c.event.timeLabel}
        </p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <Link href="/invitacion" className="btn btn-ghost text-[0.92rem]">
            Ver invitación
          </Link>
          {details.mapsUrl ? (
            <a href={details.mapsUrl} target="_blank" rel="noopener noreferrer" className="btn btn-celeste text-[0.92rem]">
              Cómo llegar
            </a>
          ) : (
            <a href="/api/ics" className="btn btn-celeste text-[0.92rem]" download>
              Guardar fecha
            </a>
          )}
        </div>
      </section>
      )}
    </div>
  );
}

function cap(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
