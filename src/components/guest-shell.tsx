"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { api } from "@/lib/client/api";
import type { PrivateDetails } from "@/lib/public-config";
import { Spinner } from "./postal";
import { useConfig } from "./config-context";

export interface GuestInfo {
  id: string;
  first_name: string;
  display_name: string;
  rsvp: "yes" | "maybe" | "no" | null;
  status: "pending" | "approved" | "rejected";
}

interface Me {
  guest: GuestInfo | null;
  recuerdo: boolean;
  details: PrivateDetails | null;
}

interface GuestCtx {
  guest: GuestInfo | null;
  recuerdo: boolean;
  /** Dirección, mapa, etc.: sólo llegan si el admin aprobó al invitado. */
  details: PrivateDetails | null;
  setGuest: (g: GuestInfo) => void;
  reload: () => Promise<void>;
}

const Ctx = createContext<GuestCtx | null>(null);
export const useGuest = () => {
  const v = useContext(Ctx);
  if (!v) throw new Error("GuestShell faltante");
  return v;
};

const NAV = [
  { href: "/hub", label: "Inicio", icon: "M4 11l8-7 8 7v9a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1z" },
  { href: "/tracker", label: "Tracker", icon: "M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21zm0-9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z" },
  { href: "/bingo", label: "Bingo", icon: "M4 4h16v16H4zM4 9.3h16M4 14.6h16M9.3 4v16M14.6 4v16" },
  { href: "/quiz", label: "Quiz", icon: "M9.2 9a3 3 0 1 1 4.3 2.7c-.9.5-1.5 1.2-1.5 2.3M12 17.5v.5M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18z" },
  { href: "/predicciones", label: "Apuestas", icon: "M4 5h16v11H9l-5 4zM8 9h8M8 12.5h5" },
  { href: "/muro", label: "Muro", icon: "M3 7l9 6 9-6M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z" },
];

export function GuestShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { quizEnabled } = useConfig();
  const nav = NAV.filter((n) => n.href !== "/quiz" || quizEnabled);
  const pathname = usePathname();
  const [state, setState] = useState<{ loading: boolean; guest: GuestInfo | null; recuerdo: boolean; details: PrivateDetails | null }>({
    loading: true,
    guest: null,
    recuerdo: false,
    details: null,
  });

  // Sin registro → al inicio. Registrado pero sin aprobar (o rechazado) → sala de espera.
  const route = useCallback(
    (r: Me) => {
      if (!r.guest) router.replace("/");
      else if (r.guest.status !== "approved") router.replace("/espera");
    },
    [router],
  );

  const reload = useCallback(async () => {
    try {
      const r = await api<Me>("/api/guest");
      setState({ loading: false, guest: r.guest, recuerdo: r.recuerdo, details: r.details });
      route(r);
    } catch {
      // sin conexión: no echamos a nadie; reintenta en la próxima navegación
      setState((s) => ({ ...s, loading: false }));
    }
  }, [route]);

  useEffect(() => {
    let alive = true;
    api<Me>("/api/guest")
      .then((r) => {
        if (!alive) return;
        setState({ loading: false, guest: r.guest, recuerdo: r.recuerdo, details: r.details });
        route(r);
      })
      .catch(() => alive && setState((s) => ({ ...s, loading: false })));
    return () => {
      alive = false;
    };
  }, [route]);

  if (state.loading) return <Spinner label="Buscando tu sobre" />;
  if (state.guest?.status !== "approved") return <Spinner label="Redirigiendo" />;

  return (
    <Ctx.Provider
      value={{
        guest: state.guest,
        recuerdo: state.recuerdo,
        details: state.details,
        setGuest: (g) => setState((s) => ({ ...s, guest: g })),
        reload,
      }}
    >
      <div className="min-h-dvh pb-[calc(84px+env(safe-area-inset-bottom))]">
        <div className="airmail-band h-2" aria-hidden />
        <main className="mx-auto w-full max-w-md px-4 pt-5">{children}</main>
      </div>
      <nav
        aria-label="Secciones"
        className="fixed bottom-0 inset-x-0 z-40 border-t-2 border-ink bg-card/95 backdrop-blur pb-[env(safe-area-inset-bottom)]"
      >
        <ul className="mx-auto max-w-md grid" style={{ gridTemplateColumns: `repeat(${nav.length}, minmax(0, 1fr))` }}>
          {nav.map((n) => {
            const active = pathname === n.href || (n.href !== "/hub" && pathname.startsWith(n.href));
            return (
              <li key={n.href}>
                <Link
                  href={n.href}
                  aria-current={active ? "page" : undefined}
                  className={`flex flex-col items-center justify-center gap-0.5 h-[64px] text-[0.72rem] font-semibold transition ${
                    active ? "text-ink" : "text-ink-soft"
                  }`}
                >
                  <span className={`grid place-items-center w-10 h-8 rounded-full transition ${active ? "bg-sol border-2 border-ink" : ""}`}>
                    <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                      <path d={n.icon} />
                    </svg>
                  </span>
                  {n.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </Ctx.Provider>
  );
}
