"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { api, ApiError } from "./api";

/** Pide `url` cada `intervalMs` (pausa con la pestaña oculta). Conserva el último dato si falla. */
export function usePoll<T>(url: string | null, intervalMs: number, opts: { auth?: boolean } = {}) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);
  const auth = opts.auth;

  const load = useCallback(async () => {
    if (!url) return;
    try {
      const d = await api<T>(url, { auth });
      if (!alive.current) return;
      setData(d);
      setError(null);
    } catch (e) {
      if (alive.current) setError(e instanceof ApiError ? e : new ApiError(0, String(e)));
    } finally {
      if (alive.current) setLoading(false);
    }
  }, [url, auth]);

  useEffect(() => {
    alive.current = true;
    if (!url) return;
    let stopped = false;
    const tick = async () => {
      if (stopped) return;
      if (document.visibilityState === "visible") await load();
      if (!stopped) timer.current = setTimeout(tick, intervalMs);
    };
    tick();
    const onVis = () => {
      if (document.visibilityState === "visible") load();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      stopped = true;
      alive.current = false;
      if (timer.current) clearTimeout(timer.current);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [url, intervalMs, load]);

  return { data, setData, error, loading, refresh: load };
}

/** Reloj vivo. Con `base` (ISO del servidor) y `rate` sigue el reloj del canal (simulado si rate ≠ 1). */
export function useNow(base?: string | null, rate = 1, tickMs = 1000): number | null {
  const [now, setNow] = useState<number | null>(null);
  const anchor = useRef<{ server: number; local: number } | null>(null);

  useEffect(() => {
    anchor.current = base ? { server: Date.parse(base), local: performance.now() } : null;
  }, [base]);

  useEffect(() => {
    const compute = () => {
      const a = anchor.current;
      setNow(a ? a.server + (performance.now() - a.local) * rate : Date.now());
    };
    compute();
    const id = setInterval(compute, rate > 1 ? Math.min(tickMs, 250) : tickMs);
    return () => clearInterval(id);
  }, [rate, tickMs, base]);

  return now;
}

const RM = "(prefers-reduced-motion: reduce)";
function subscribeRM(cb: () => void) {
  const mq = window.matchMedia(RM);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

export function useReducedMotionPref(): boolean {
  return useSyncExternalStore(subscribeRM, () => window.matchMedia(RM).matches, () => false);
}
