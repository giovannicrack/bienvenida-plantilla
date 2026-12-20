"use client";

// Sala de espera: el invitado se registró pero el admin todavía no lo aprobó.
// Mientras tanto no ve nada privado (ni dirección, ni tracker, ni muro). La pantalla
// pregunta cada pocos segundos y se abre sola cuando lo aprueban.

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "motion/react";
import { api, clearToken } from "@/lib/client/api";
import { AirmailBand, Postmark, Spinner, WingedPackage } from "./postal";
import { useConfig } from "./config-context";

type Status = "pending" | "approved" | "rejected";
interface Me {
  guest: { first_name: string; status: Status } | null;
}

export function Pending() {
  const router = useRouter();
  const c = useConfig();
  const [me, setMe] = useState<Me["guest"] | undefined>(undefined);
  const [leaving, setLeaving] = useState(false);
  const wasPending = useRef(false);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const check = async () => {
      try {
        const r = await api<Me>("/api/guest");
        if (!alive) return;
        if (!r.guest) return router.replace("/");
        if (r.guest.status === "approved") {
          // Recién aprobado → que vea la invitación con toda la ceremonia.
          return router.replace(wasPending.current ? "/invitacion?nuevo=1" : "/hub");
        }
        if (r.guest.status === "pending") wasPending.current = true;
        setMe(r.guest);
      } catch {
        // sin conexión: reintenta
      }
      if (alive) timer = setTimeout(check, document.visibilityState === "visible" ? 6000 : 20000);
    };
    check();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [router]);

  async function leave() {
    setLeaving(true);
    try {
      await api("/api/guest", { method: "DELETE" });
    } catch {}
    clearToken();
    router.replace("/");
  }

  if (!me) return <Spinner label="Buscando tu sobre" />;
  const rejected = me.status === "rejected";

  return (
    <main className="min-h-dvh flex flex-col">
      <AirmailBand />
      <div className="mx-auto w-full max-w-md px-4 pt-8 pb-16 flex-1">
        <p className="label-mono text-ink-soft">Correo de abrazos · {rejected ? "devolución" : "aduana"}</p>

        <div className="relative mt-6 rounded-[18px] border-2 border-ink bg-card p-6 pt-8 shadow-[5px_5px_0_var(--ink)]">
          <motion.div
            className="absolute -top-7 right-3"
            initial={{ scale: 2.4, opacity: 0, rotate: -35 }}
            animate={{ scale: 1, opacity: 0.92, rotate: -12 }}
            transition={{ delay: 0.25, duration: 0.25, ease: [0.5, 0, 0.75, 0] }}
          >
            <Postmark size={96} center={rejected ? "DEVUELTO" : "EN ADUANA"} />
          </motion.div>

          <WingedPackage size={70} className={rejected ? "" : "anim-float"} flap={!rejected} />

          {rejected ? (
            <>
              <h1 className="font-display text-[2.1rem] leading-[1.03] mt-4">No pudimos confirmar tu invitación</h1>
              <p className="mt-3 text-[1.02rem] text-ink-soft">
                {me.first_name}, el organizador no habilitó este ingreso. Si creés que es un error, escribile a quien te mandó el link.
              </p>
            </>
          ) : (
            <>
              <h1 className="font-display text-[2.1rem] leading-[1.03] mt-4">
                Tu sobre está
                <br />
                en aduana<span className="text-sello">.</span>
              </h1>
              <p className="mt-3 text-[1.02rem] text-ink-soft">
                ¡Hola, <b className="text-ink">{me.first_name}</b>! Para cuidar la sorpresa de {c.name} y la dirección de la fiesta, quien
                organiza revisa cada ingreso a mano.
              </p>
              <div className="mt-5 flex items-center gap-3 rounded-xl border-2 border-dashed border-ink/30 bg-paper p-3">
                <span className="relative grid place-items-center w-4 h-4 shrink-0" aria-hidden>
                  <span className="absolute inset-0 rounded-full bg-yerba/40 animate-ping" />
                  <span className="relative w-2.5 h-2.5 rounded-full bg-yerba" />
                </span>
                <p className="text-[0.92rem]">
                  Apenas te habiliten, <b>esta pantalla se abre sola</b>. No hace falta recargar ni volver a registrarte.
                </p>
              </div>
            </>
          )}
        </div>

        <button onClick={leave} disabled={leaving} className="mt-6 w-full text-center text-[0.9rem] text-ink-soft underline min-h-[44px]">
          {rejected ? "Salir" : `¿No sos ${me.first_name}? Salir`}
        </button>
      </div>
    </main>
  );
}
