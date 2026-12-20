"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "motion/react";
import { useConfig } from "./config-context";
import { AirmailBand, Postmark, WingedPackage } from "./postal";
import { api, saveToken } from "@/lib/client/api";

type Rsvp = "yes" | "maybe" | "no";
type Status = "pending" | "approved" | "rejected";
const RSVP: { v: Rsvp; label: string; color: string }[] = [
  { v: "yes", label: "Voy", color: "bg-sol" },
  { v: "maybe", label: "Capaz", color: "bg-celeste" },
  { v: "no", label: "No puedo", color: "bg-card" },
];

export function Landing() {
  const c = useConfig();
  const router = useRouter();
  const [checking, setChecking] = useState(true);
  const [mode, setMode] = useState<"register" | "login">("register");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [contact, setContact] = useState("");
  const [rsvp, setRsvp] = useState<Rsvp | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Aviso amarillo (no es un error): "¡ya estás registrado/a!"
  const [notice, setNotice] = useState<string | null>(null);
  // Login: sólo si dos personas comparten número se pide también el nombre.
  const [needName, setNeedName] = useState(false);

  function switchMode(m: "register" | "login") {
    setMode(m);
    setError(null);
    setNotice(null);
  }

  useEffect(() => {
    api<{ guest: { status: Status } | null }>("/api/guest")
      .then((r) => {
        // Ya registrado: aprobado → adentro; esperando o rechazado → sala de espera.
        if (r.guest) router.replace(r.guest.status === "approved" ? "/hub" : "/espera");
        else setChecking(false);
      })
      .catch(() => setChecking(false));
  }, [router]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if ((mode === "register" || needName) && !firstName.trim()) return setError("Poné tu nombre así sabemos quién sos 🙂");
    if (contact.replace(/\D/g, "").length < 8) return setError("Poné tu celular con característica (ej. 341 555-1234).");
    setBusy(true);
    try {
      if (mode === "register") {
        const r = await api<{ token: string; guest: { status: Status } }>("/api/guest", {
          body: { firstName, lastName: lastName || null, contact, rsvp },
        });
        saveToken(r.token);
        router.push(r.guest.status === "approved" ? "/invitacion?nuevo=1" : "/espera");
      } else {
        const r = await api<{ token: string; guest: { status: Status } }>("/api/guest/login", {
          body: { contact, firstName: needName ? firstName : null },
        });
        saveToken(r.token);
        router.push(r.guest.status === "approved" ? "/hub" : "/espera");
      }
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (mode === "register" && status === 409) {
        // Ese celular ya está anotado: lo mandamos a "Ya me registré" con el número cargado.
        setMode("login");
        setNotice((err as Error).message);
      } else if (mode === "login" && status === 409) {
        setNeedName(true);
        setError((err as Error).message);
      } else {
        setError((err as Error).message);
      }
      setBusy(false);
    }
  }

  return (
    <main className="min-h-dvh flex flex-col">
      <AirmailBand />
      <div className="mx-auto w-full max-w-md px-4 pb-16 pt-6 flex-1">
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
          <p className="label-mono text-ink-soft">Correo de abrazos · envío especial</p>
          <h1 className="font-display text-[2.6rem] leading-[1] mt-2">
            Te llegó
            <br />
            un sobre<span className="text-sello">.</span>
          </h1>
          <p className="mt-3 text-[1.05rem] text-ink-soft max-w-[30ch]">
            Viene de {c.pkg.originCity}, con remitente conocido y fecha de entrega: <b className="text-ink">{c.event.weekdayLabel}</b>.
          </p>
        </motion.div>

        {/* Sobre */}
        <motion.form
          onSubmit={submit}
          initial={{ opacity: 0, y: 30, rotate: -1.5 }}
          animate={{ opacity: 1, y: 0, rotate: 0 }}
          transition={{ delay: 0.15, type: "spring", stiffness: 120, damping: 16 }}
          className="relative mt-8 bg-paper-2 rounded-[18px] p-5 pt-16 shadow-[0_18px_40px_-22px_rgba(28,39,66,.55)] airmail"
          aria-label={mode === "register" ? "Registro" : "Ingreso"}
        >
          <div className="absolute -top-5 right-4 rotate-[8deg]">
            <div className="stamp w-[86px]">
              <div className="aspect-[4/5] bg-celeste grid place-items-center">
                <WingedPackage size={60} />
              </div>
            </div>
          </div>
          <Postmark className="absolute top-1 left-0 -rotate-[10deg] opacity-80" size={70} center="POR AVIÓN" top="BARCELONA · ESPAÑA" bottom="CABA · ARG" />

          {/* Selector bien visible: así nadie se registra dos veces por no encontrar "ya me registré". */}
          <div className="mt-4 grid grid-cols-2 rounded-2xl border-2 border-ink bg-card p-1 gap-1" role="tablist" aria-label="¿Primera vez o ya te registraste?">
            {(
              [
                { m: "register", label: "✉️ Primera vez" },
                { m: "login", label: "🔑 Ya me registré" },
              ] as const
            ).map((t) => (
              <button
                key={t.m}
                type="button"
                role="tab"
                aria-selected={mode === t.m}
                onClick={() => switchMode(t.m)}
                className={`min-h-[52px] rounded-xl font-bold text-[1rem] transition ${
                  mode === t.m ? "bg-ink text-card shadow-[2px_2px_0_var(--sello)]" : "text-ink-soft"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {notice && (
            <p role="status" className="mt-4 rounded-xl border-2 border-ink bg-sol px-3 py-2.5 font-bold text-[1rem]">
              {notice}
            </p>
          )}

          <p className="label-mono text-ink-soft mt-4">{mode === "register" ? "Destinatario" : "Entrá con tu celu"}</p>
          <div className="mt-3 space-y-3">
            {(mode === "register" || needName) && (
              <label className="block">
                <span className="sr-only">Nombre</span>
                <input
                  className="field"
                  placeholder="Tu nombre *"
                  autoComplete="given-name"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  maxLength={40}
                  required
                />
              </label>
            )}
            {mode === "register" && (
              <label className="block">
                <span className="sr-only">Apellido o apodo</span>
                <input
                  className="field"
                  placeholder="Apellido o apodo (opcional)"
                  autoComplete="family-name"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  maxLength={40}
                />
              </label>
            )}
            <label className="block">
              <span className="sr-only">Celular</span>
              <input
                className="field"
                placeholder={mode === "register" ? "Tu celular * (ej. 341 555-1234)" : "El celular con el que te registraste"}
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                maxLength={30}
                required
                autoFocus={mode === "login"}
              />
              <span className="block mt-1.5 text-[0.8rem] text-ink-soft">
                {mode === "register" ? "Con este número volvés a entrar desde cualquier celu, sin registrarte de nuevo." : "No hace falta nada más: sólo tu número."}
              </span>
            </label>
          </div>

          {mode === "register" && (
            <fieldset className="mt-5">
              <legend className="label-mono text-ink-soft">¿Venís?</legend>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {RSVP.map((o) => (
                  <button
                    type="button"
                    key={o.v}
                    onClick={() => setRsvp(o.v)}
                    aria-pressed={rsvp === o.v}
                    className={`min-h-[52px] rounded-xl border-2 border-ink font-bold transition ${
                      rsvp === o.v ? `${o.color} shadow-[3px_3px_0_var(--ink)] -translate-y-0.5` : "bg-card/60 text-ink-soft"
                    }`}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </fieldset>
          )}

          {error && (
            <p role="alert" className="mt-4 rounded-lg bg-sello/10 border border-sello/40 px-3 py-2 text-[0.95rem] text-sello font-semibold">
              {error}
            </p>
          )}

          <button type="submit" className="btn btn-sello w-full mt-6 text-lg" disabled={busy || checking}>
            {busy ? "Abriendo…" : mode === "register" ? "Abrir el sobre ✉️" : "Entrar"}
          </button>
        </motion.form>

        <button
          type="button"
          onClick={() => switchMode(mode === "register" ? "login" : "register")}
          className="mt-5 w-full text-center text-[0.95rem] underline underline-offset-4 decoration-2 decoration-celeste min-h-[44px]"
        >
          {mode === "register" ? "¿Ya te registraste? Entrá sólo con tu celu" : "¿Es tu primera vez? Registrate"}
        </button>
      </div>
    </main>
  );
}
