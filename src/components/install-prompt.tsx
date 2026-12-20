"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

// Cartel "Agregala a tu pantalla de inicio". Android/Chrome: botón que abre el instalador
// nativo (si el navegador lo ofrece). iPhone: instrucciones (Apple no permite un botón).
// No aparece en la compu, si ya está instalada o si la persona lo cerró.

type Mode = "none" | "android" | "ios" | "inapp";
const DISMISS_KEY = "rcb_install_dismissed";

interface InstallEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

function detect(): Mode {
  try {
    if (localStorage.getItem(DISMISS_KEY)) return "none";
  } catch {}
  const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
  if (standalone) return "none";
  const ua = navigator.userAgent;
  if (/WhatsApp|FBAN|FBAV|Instagram/i.test(ua)) return "inapp";
  if (/iPhone|iPad|iPod/i.test(ua)) return "ios";
  if (/Android/i.test(ua)) return "android";
  return "none";
}

const noop = () => () => {};

export function InstallPrompt() {
  const detected = useSyncExternalStore(noop, detect, () => "none" as Mode);
  const [hidden, setHidden] = useState(false);
  const [installEvent, setInstallEvent] = useState<InstallEvent | null>(null);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault(); // lo mostramos nosotros con el botón
      setInstallEvent(e as InstallEvent);
    };
    const onInstalled = () => setHidden(true);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (hidden || detected === "none") return null;

  function dismiss() {
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch {}
    setHidden(true);
  }

  async function install() {
    if (!installEvent) return;
    await installEvent.prompt();
    const { outcome } = await installEvent.userChoice;
    if (outcome === "accepted") setHidden(true);
    setInstallEvent(null);
  }

  return (
    <section className="relative rounded-[16px] border-2 border-ink bg-celeste/25 p-4 pr-10" aria-label="Instalar en el celular">
      <button onClick={dismiss} className="absolute top-1.5 right-1.5 w-9 h-9 grid place-items-center text-ink-soft text-lg" aria-label="Cerrar">
        ✕
      </button>
      <p className="font-bold text-[1.02rem]">📲 Tenela a mano el día del vuelo</p>
      {detected === "inapp" && (
        <p className="text-[0.9rem] mt-1">
          Estás dentro de otra app. Abrí este link en <b>Chrome</b> o <b>Safari</b> (menú ⋮ o ••• → “Abrir en el navegador”) y desde ahí la agregás a tu pantalla de inicio.
        </p>
      )}
      {detected === "ios" && (
        <p className="text-[0.9rem] mt-1">
          Tocá <ShareIcon /> <b>Compartir</b> y después <b>“Agregar a inicio”</b>. Queda con su ícono y se abre como una app. Si estás dentro de WhatsApp, primero abrila en Safari.
        </p>
      )}
      {detected === "android" &&
        (installEvent ? (
          <>
            <p className="text-[0.9rem] mt-1">Instalala y queda con su ícono, a un toque, como una app.</p>
            <button className="btn btn-ink mt-3 w-full" onClick={install}>
              Instalar
            </button>
          </>
        ) : (
          <p className="text-[0.9rem] mt-1">
            En Chrome tocá el menú <b>⋮</b> y después <b>“Agregar a la pantalla principal”</b> (o “Instalar app”). Si estás dentro de WhatsApp, primero ⋮ → “Abrir en Chrome”.
          </p>
        ))}
    </section>
  );
}

function ShareIcon() {
  return (
    <svg viewBox="0 0 24 24" width="17" height="17" className="inline -mt-1" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 3v12M8 7l4-4 4 4M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1" />
    </svg>
  );
}
