"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useAnimationControls } from "motion/react";
import { useConfig } from "./config-context";
import { Postmark, Spinner } from "./postal";
import { api } from "@/lib/client/api";
import type { PrivateDetails } from "@/lib/public-config";
import { useReducedMotionPref } from "@/lib/client/hooks";

const CONFETTI = ["#6cace4", "#ffffff", "#f5b321", "#d2452f", "#cfe4f6"];

async function burst() {
  const confetti = (await import("canvas-confetti")).default;
  const base = { colors: CONFETTI, ticks: 260, gravity: 0.9, scalar: 1.05, disableForReducedMotion: true };
  confetti({ ...base, particleCount: 90, spread: 75, startVelocity: 48, origin: { x: 0.1, y: 0.75 }, angle: 60 });
  confetti({ ...base, particleCount: 90, spread: 75, startVelocity: 48, origin: { x: 0.9, y: 0.75 }, angle: 120 });
  setTimeout(() => confetti({ ...base, particleCount: 70, spread: 120, startVelocity: 30, origin: { x: 0.5, y: 0.35 } }), 350);
}

/** La invitación (con la dirección) sólo se abre para invitados aprobados por el admin. */
export function Invitation() {
  const router = useRouter();
  const [me, setMe] = useState<{ name: string; details: PrivateDetails } | null>(null);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    api<{ guest: { first_name: string; status: string } | null; details: PrivateDetails | null }>("/api/guest")
      .then((r) => {
        if (!r.guest) router.replace("/");
        else if (r.guest.status !== "approved" || !r.details) router.replace("/espera");
        else setMe({ name: r.guest.first_name, details: r.details });
      })
      .catch(() => setOffline(true));
  }, [router]);

  if (offline) return <p className="p-8 text-center text-sello font-semibold">Sin conexión. Revisá internet y recargá la página.</p>;
  if (!me) return <Spinner label="Abriendo tu sobre" />;
  return <InvitationCard guestName={me.name} d={me.details} />;
}

function InvitationCard({ guestName, d }: { guestName: string; d: PrivateDetails }) {
  const c = useConfig();
  const reduced = useReducedMotionPref();
  const [stage, setStage] = useState<"envelope" | "card">("envelope");
  const [skip, setSkip] = useState(false);
  const card = useAnimationControls();
  const fired = useRef(false);

  // Secuencia: sobre → se abre → sale la postal → matasellos + confetti.
  useEffect(() => {
    if (reduced || skip) return;
    const t = setTimeout(() => setStage("card"), 1900);
    return () => clearTimeout(t);
  }, [reduced, skip]);
  const shown = reduced || skip ? "card" : stage;

  useEffect(() => {
    if (shown !== "card" || fired.current) return;
    fired.current = true;
    if (reduced) return;
    const t = setTimeout(() => {
      card.start({ x: [0, -7, 6, -3, 0], rotate: [0, -0.8, 0.6, 0], transition: { duration: 0.35 } });
      burst();
    }, skip ? 350 : 1250);
    return () => clearTimeout(t);
  }, [shown, reduced, skip, card]);

  const fast = reduced || skip;

  return (
    <main className="relative min-h-dvh overflow-hidden px-4 py-8 flex flex-col items-center">
      {/* fondo: rayos de sol de mayo muy suaves */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.22]"
        style={{
          background:
            "repeating-conic-gradient(from 0deg at 50% 38%, var(--sol) 0 6deg, transparent 6deg 18deg)",
          maskImage: "radial-gradient(circle at 50% 38%, #000 0 25%, transparent 70%)",
          WebkitMaskImage: "radial-gradient(circle at 50% 38%, #000 0 25%, transparent 70%)",
        }}
      />

      {shown === "envelope" && !fast && (
        <button onClick={() => setSkip(true)} className="absolute top-4 right-4 z-20 label-mono text-ink-soft min-h-[44px] px-3">
          Saltar ⏭
        </button>
      )}

      <AnimatePresence mode="wait">
        {shown === "envelope" ? (
          <motion.div
            key="env"
            className="relative mt-[18vh] w-[300px] h-[200px]"
            initial={{ y: 80, opacity: 0, rotate: -6 }}
            animate={{ y: 0, opacity: 1, rotate: [-6, 3, -2, 0] }}
            exit={{ y: 140, opacity: 0, transition: { duration: 0.45, ease: "easeIn" } }}
            transition={{ duration: 0.7 }}
            style={{ perspective: 800 }}
          >
            <div className="absolute inset-0 rounded-[14px] bg-kraft airmail shadow-[0_24px_50px_-24px_rgba(28,39,66,.7)]" />
            {/* postal asomando */}
            <motion.div
              className="absolute left-5 right-5 top-4 h-[150px] rounded-lg bg-card"
              initial={{ y: 0 }}
              animate={{ y: -110 }}
              transition={{ delay: 1.05, duration: 0.7, ease: [0.2, 0.8, 0.2, 1] }}
            >
              <p className="font-display text-center text-[1.5rem] mt-5 text-ink">¡Hola!</p>
            </motion.div>
            {/* frente del sobre */}
            <div
              className="absolute inset-x-0 bottom-0 h-[150px] rounded-b-[14px] bg-kraft"
              style={{ clipPath: "polygon(0 0, 50% 55%, 100% 0, 100% 100%, 0 100%)" }}
            />
            {/* solapa */}
            <motion.div
              className="absolute inset-x-0 top-0 h-[115px] origin-top"
              style={{ clipPath: "polygon(0 0, 100% 0, 50% 100%)", background: "var(--kraft-deep)", backfaceVisibility: "hidden" }}
              initial={{ rotateX: 0 }}
              animate={{ rotateX: 180 }}
              transition={{ delay: 0.6, duration: 0.5, ease: "easeInOut" }}
            />
            <div className="absolute left-1/2 top-[92px] -translate-x-1/2 w-9 h-9 rounded-full bg-sello grid place-items-center text-card text-lg font-display shadow">
              ♥
            </div>
          </motion.div>
        ) : (
          <motion.article
            key="card"
            animate={card}
            className="relative z-10 w-full max-w-md"
            aria-label="Invitación"
          >
            <motion.div
              initial={fast ? false : { y: 120, opacity: 0, rotate: 3, scale: 0.9 }}
              animate={{ y: 0, opacity: 1, rotate: -0.6, scale: 1 }}
              transition={{ type: "spring", stiffness: 110, damping: 15 }}
              className="relative bg-card airmail rounded-[16px] px-5 pt-6 pb-6 shadow-[0_30px_60px_-30px_rgba(28,39,66,.7)]"
            >
              <p className="label-mono text-ink-soft pr-28">Tarjeta postal · Correo de abrazos</p>

              <motion.div
                className="absolute -top-6 -right-2 w-[118px] rotate-[6deg]"
                initial={fast ? false : { scale: 0.4, opacity: 0, rotate: 30 }}
                animate={{ scale: 1, opacity: 1, rotate: 6 }}
                transition={{ delay: fast ? 0 : 0.35, type: "spring", stiffness: 160, damping: 12 }}
              >
                <div className="stamp">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={d.photoUrl}
                    alt={d.photoAlt}
                    className="block aspect-[4/5] w-full object-cover"
                    onError={(e) => {
                      // Navegadores dentro de WhatsApp a veces no mandan la cookie: dibujo de reemplazo.
                      if (!e.currentTarget.src.endsWith(".svg")) e.currentTarget.src = "/homenajeada-placeholder.svg";
                    }}
                  />
                </div>
              </motion.div>

              <motion.div
                className="absolute top-20 right-10 pointer-events-none"
                initial={fast ? { opacity: 0.9, scale: 1, rotate: -14 } : { opacity: 0, scale: 2.6, rotate: -30 }}
                animate={{ opacity: 0.9, scale: 1, rotate: -14 }}
                transition={{ delay: fast ? 0 : 1.2, duration: 0.22, ease: [0.5, 0, 0.75, 0] }}
              >
                <Postmark size={74} />
              </motion.div>

              <motion.h1
                className="font-display text-[2.35rem] leading-[1.02] mt-16 text-ink"
                initial={fast ? false : { opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: fast ? 0 : 0.5, duration: 0.5 }}
              >
                {c.texts.inviteHeadline}
              </motion.h1>
              <motion.p
                className="mt-3 text-[1.02rem] text-ink-soft"
                initial={fast ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: fast ? 0 : 0.8 }}
              >
                {c.texts.inviteSubline}
              </motion.p>

              <dl className="mt-6 border-t-2 border-dashed border-ink/20 pt-4 space-y-3">
                {[
                  { k: "Cuándo", v: `${capitalize(c.event.weekdayLabel)} · ${c.event.timeLabel}` },
                  { k: "Dónde", v: `${d.venueName} — ${d.address}`, href: d.mapsUrl || undefined },
                  { k: "Para", v: guestName },
                ].map((row, i) => (
                  <motion.div
                    key={row.k}
                    className="grid grid-cols-[76px_1fr] gap-3 items-baseline"
                    initial={fast ? false : { opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: fast ? 0 : 1.5 + i * 0.12 }}
                  >
                    <dt className="label-mono text-ink-soft">{row.k}</dt>
                    <dd className="font-semibold text-[1.05rem] leading-snug">
                      {row.href ? (
                        <a href={row.href} target="_blank" rel="noopener noreferrer" className="underline decoration-celeste decoration-2 underline-offset-4">
                          {row.v}
                        </a>
                      ) : (
                        row.v
                      )}
                    </dd>
                  </motion.div>
                ))}
              </dl>
              <p className="mt-4 text-[0.95rem] italic text-ink-soft">{d.notes}</p>

              <motion.div
                className="mt-6 grid grid-cols-2 gap-3"
                initial={fast ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: fast ? 0 : 1.9 }}
              >
                <a href="/api/ics" className="btn btn-celeste text-[0.9rem] px-2 whitespace-nowrap" download>
                  📅 Guardar fecha
                </a>
                <a href={d.googleCalendarUrl} target="_blank" rel="noopener noreferrer" className="btn btn-ghost text-[0.9rem] px-2 whitespace-nowrap">
                  Google Calendar
                </a>
              </motion.div>
            </motion.div>

            <motion.div
              className="mt-6"
              initial={fast ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: fast ? 0 : 2.2 }}
            >
              <Link href="/hub" className="btn btn-ink w-full text-lg">
                Seguir al paquete →
              </Link>
            </motion.div>
          </motion.article>
        )}
      </AnimatePresence>
    </main>
  );
}

function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
