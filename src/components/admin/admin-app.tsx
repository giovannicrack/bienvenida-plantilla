"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { adminOverview } from "@/lib/admin";
import { api } from "@/lib/client/api";
import { usePoll } from "@/lib/client/hooks";
import { Spinner, WingedPackage } from "../postal";
import { AdminTracker, AdminSim } from "./admin-tracker";
import { AdminHealth } from "./admin-health";
import { AdminActivities, AdminGuests, PendingGuests } from "./admin-activities";

export type Overview = Awaited<ReturnType<typeof adminOverview>>;
export type Channel = "live" | "sim";

interface AdminCtx {
  channel: Channel;
  ov: Overview;
  act: (payload: Record<string, unknown>, okMsg?: string) => Promise<Record<string, unknown> | null>;
  refresh: () => void;
  toast: (msg: string, kind?: "ok" | "err") => void;
}
const Ctx = createContext<AdminCtx | null>(null);
export const useAdmin = () => {
  const v = useContext(Ctx);
  if (!v) throw new Error("AdminCtx faltante");
  return v;
};

export function AdminApp() {
  const [auth, setAuth] = useState<"checking" | "no" | "yes">("checking");
  useEffect(() => {
    api<{ admin: boolean }>("/api/admin/session")
      .then((r) => setAuth(r.admin ? "yes" : "no"))
      .catch(() => setAuth("no"));
  }, []);
  if (auth === "checking") return <Spinner label="Verificando" />;
  if (auth === "no") return <PinGate onOk={() => setAuth("yes")} />;
  return <Panel onLogout={() => setAuth("no")} />;
}

function PinGate({ onOk }: { onOk: () => void }) {
  const [pin, setPin] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e?: React.FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await api("/api/admin/session", { body: { pin } });
      onOk();
    } catch (er) {
      setErr((er as Error).message);
      setPin("");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="mx-auto max-w-sm px-4 py-12">
      <WingedPackage size={72} className="mx-auto anim-float" />
      <h1 className="font-display text-[2.2rem] text-center mt-3">Centro de despacho</h1>
      <p className="text-center text-ink-soft">Sólo para el organizador.</p>
      <form onSubmit={submit} className="mt-6 space-y-3">
        <label htmlFor="pin" className="sr-only">
          PIN
        </label>
        <input
          id="pin"
          className="field text-center text-2xl tracking-[0.4em] font-mono"
          type="password"
          inputMode="numeric"
          autoComplete="current-password"
          placeholder="PIN"
          value={pin}
          onChange={(e) => setPin(e.target.value)}
          autoFocus
        />
        {err && <p className="text-sello font-semibold text-center">{err}</p>}
        <button className="btn btn-ink w-full text-lg" disabled={busy || !pin}>
          Entrar
        </button>
      </form>
    </main>
  );
}

const TABS = [
  { id: "tracker", label: "Tracker" },
  { id: "sim", label: "Simulación" },
  { id: "salud", label: "Salud" },
  { id: "actividades", label: "Actividades" },
  { id: "invitados", label: "Invitados" },
] as const;
type Tab = (typeof TABS)[number]["id"];

function Panel({ onLogout }: { onLogout: () => void }) {
  // (Panel sólo se monta en el navegador, después de validar la sesión.)
  const [channel, setChannel] = useState<Channel>(() => {
    try {
      return localStorage.getItem("rcb_admin_channel") === "sim" ? "sim" : "live";
    } catch {
      return "live";
    }
  });
  const [tab, setTab] = useState<Tab>("tracker");
  const [toastMsg, setToastMsg] = useState<{ msg: string; kind: "ok" | "err" } | null>(null);
  const { data: ov, refresh, error } = usePoll<Overview>(`/api/admin/overview?channel=${channel}`, channel === "sim" ? 2500 : 8000);

  const switchChannel = (c: Channel) => {
    setChannel(c);
    try {
      localStorage.setItem("rcb_admin_channel", c);
    } catch {}
    if (c === "live" && tab === "sim") setTab("tracker");
  };

  const toast = useCallback((msg: string, kind: "ok" | "err" = "ok") => {
    setToastMsg({ msg, kind });
    setTimeout(() => setToastMsg(null), 2600);
  }, []);

  // Las acciones se ejecutan EN ORDEN, una por vez: dos toques rápidos (ej. "600×" y
  // "Iniciar") nunca se pisan entre sí.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const act = useCallback(
    (payload: Record<string, unknown>, okMsg = "Listo ✔") => {
      const run = async () => {
        try {
          const r = await api<Record<string, unknown>>("/api/admin/action", { body: { channel, payload } });
          toast(okMsg);
          refresh();
          return r;
        } catch (e) {
          toast((e as Error).message, "err");
          if ((e as { status?: number }).status === 401) onLogout();
          return null;
        }
      };
      const p = queue.current.then(run, run);
      queue.current = p;
      return p;
    },
    [channel, refresh, toast, onLogout],
  );

  // Pestaña del navegador con el número de pedidos esperando: se nota aunque estés en otra app.
  const pendingCount = ov?.guests.counts.pending ?? 0;
  useEffect(() => {
    document.title = pendingCount > 0 ? `(${pendingCount}) 🛃 Centro de despacho` : "Centro de despacho";
  }, [pendingCount]);

  if (error?.status === 401) {
    onLogout();
    return null;
  }

  const sim = channel === "sim";
  return (
    <div className={`min-h-dvh pb-24 ${sim ? "bg-[#e9e2f3]" : ""}`}>
      <header className="sticky top-0 z-40 bg-ink text-card">
        {sim && (
          <div className="airmail-band py-1">
            <p className="mx-auto w-fit rounded bg-ink px-3 font-mono font-bold text-sol tracking-[0.12em] text-[0.72rem] whitespace-nowrap">SIMULACIÓN · los invitados no la ven</p>
          </div>
        )}
        <div className="mx-auto max-w-md px-3 pt-3 pb-2 flex items-center gap-2">
          <div className="grid grid-cols-2 flex-1 rounded-xl bg-card/10 p-1" role="tablist" aria-label="Canal">
            {(["live", "sim"] as Channel[]).map((c) => (
              <button
                key={c}
                role="tab"
                aria-selected={channel === c}
                onClick={() => switchChannel(c)}
                className={`min-h-[44px] rounded-lg font-bold text-[0.95rem] ${channel === c ? (c === "live" ? "bg-sello text-card" : "bg-sol text-ink") : "text-card/70"}`}
              >
                {c === "live" ? "● EN VIVO" : "SIMULACIÓN"}
              </button>
            ))}
          </div>
          <button
            onClick={async () => {
              await api("/api/admin/session", { method: "DELETE" });
              onLogout();
            }}
            className="min-h-[44px] px-3 text-[0.8rem] text-card/70 underline"
          >
            Salir
          </button>
        </div>
        <nav className="mx-auto max-w-md px-2 pb-2 flex gap-1 overflow-x-auto" aria-label="Secciones del panel">
          {TABS.filter((t) => t.id !== "sim" || sim).map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              aria-current={tab === t.id ? "page" : undefined}
              className={`shrink-0 min-h-[40px] rounded-full px-4 text-[0.9rem] font-semibold ${tab === t.id ? "bg-card text-ink" : "text-card/80"}`}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-md px-4 pt-4">
        {!ov ? (
          <Spinner label="Cargando panel" />
        ) : (
          <Ctx.Provider value={{ channel, ov, act, refresh, toast }}>
            <PendingGuests />
            {tab === "tracker" && <AdminTracker />}
            {tab === "sim" && sim && <AdminSim />}
            {tab === "salud" && <AdminHealth />}
            {tab === "actividades" && <AdminActivities />}
            {tab === "invitados" && <AdminGuests />}
          </Ctx.Provider>
        )}
      </main>

      {toastMsg && (
        <div
          role="status"
          className={`fixed bottom-5 left-1/2 z-50 -translate-x-1/2 max-w-[90vw] rounded-xl border-2 border-ink px-4 py-3 font-semibold shadow-[3px_3px_0_var(--ink)] ${
            toastMsg.kind === "ok" ? "bg-sol" : "bg-sello text-card"
          }`}
        >
          {toastMsg.msg}
        </div>
      )}
    </div>
  );
}

/** Tarjeta simple del panel. */
export function Card({ title, children, className = "" }: { title?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border-2 border-ink bg-card p-4 mb-4 ${className}`}>
      {title && <h2 className="label-mono text-ink-soft mb-3">{title}</h2>}
      {children}
    </section>
  );
}

export function Toggle({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="w-full flex items-center justify-between gap-3 min-h-[56px] text-left"
    >
      <span>
        <span className="font-bold block">{label}</span>
        {hint && <span className="text-[0.82rem] text-ink-soft">{hint}</span>}
      </span>
      <span className={`relative shrink-0 w-14 h-8 rounded-full border-2 border-ink transition ${checked ? "bg-yerba" : "bg-paper-2"}`}>
        <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-card border-2 border-ink transition-all ${checked ? "left-6" : "left-0.5"}`} />
      </span>
    </button>
  );
}
