"use client";

import { useState } from "react";
import { api } from "@/lib/client/api";
import { formatAgo, formatDayShort, formatTime } from "@/lib/time";
import { Card, Toggle, useAdmin } from "./admin-app";

const GUARD: Record<string, string> = {
  ok: "Lista para consultar",
  recuerdo: "Modo recuerdo: no consulta",
  pausada: "API PAUSADA (todo manual)",
  sin_api_key: "Falta la API key del proveedor",
  antes_de_ventana: "Fuera de ventana: todavía no consulta",
  despues_de_ventana: "Ventana terminada: ya no consulta",
  cupo_agotado: "Cupo agotado",
  backoff: "Esperando para reintentar (backoff)",
  fresco: "Dato fresco: esperando el intervalo",
};

const PHASE: Record<string, string> = {
  before_window: "antes de la ventana",
  pre_departure: "en tierra antes de despegar",
  connection: "en conexión",
  in_flight: "en vuelo",
  landed: "aterrizado",
  after_window: "después de la ventana",
};

function Bar({ value, max, label }: { value: number; max: number; label: string }) {
  const pct = Math.min(100, Math.round((value / Math.max(1, max)) * 100));
  return (
    <div>
      <div className="flex justify-between text-[0.88rem]">
        <span className="font-semibold">{label}</span>
        <span className="font-mono">
          {value} / {max}
        </span>
      </div>
      <div className="h-3 rounded-full bg-paper-2 border border-ink/20 overflow-hidden mt-1">
        <div className={`h-full ${pct > 85 ? "bg-sello" : pct > 60 ? "bg-sol" : "bg-yerba"}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function AdminHealth() {
  const { ov, act, channel } = useAdmin();
  const h = ov.health;
  const now = Date.parse(ov.state.now);
  const err = h.cache.lastError;
  const statusColor = h.guard === "ok" || h.guard === "fresco" ? "bg-yerba" : h.guard === "antes_de_ventana" || h.guard === "despues_de_ventana" ? "bg-celeste" : "bg-sello";

  return (
    <div>
      {h.pending.length > 0 && channel === "live" && (
        <Card title={`Pendientes de configurar (${h.pending.length})`} className="bg-[#fdf3d8]">
          <ul className="list-disc pl-5 space-y-1 text-[0.9rem]">
            {h.pending.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </Card>
      )}

      <Card title="Estado del proveedor">
        <div className="flex items-center gap-3">
          <span className={`w-4 h-4 rounded-full ${statusColor} pulse-dot`} />
          <p className="font-bold text-[1.05rem]">{GUARD[h.guard] ?? h.guard}</p>
        </div>
        <dl className="mt-3 grid grid-cols-[120px_1fr] gap-y-1.5 text-[0.9rem]">
          <dt className="text-ink-soft">Proveedor</dt>
          <dd className="font-semibold">
            {h.provider} {h.chain.length > 1 && `(respaldo: ${h.chain.slice(1).join(", ")})`}
          </dd>
          <dt className="text-ink-soft">API keys</dt>
          <dd className="font-mono text-[0.8rem]">
            {Object.entries(h.providersConfigured)
              .filter(([k]) => k !== "mock")
              .map(([k, v]) => `${k} ${v ? "✓" : "✗"}`)
              .join(" · ")}
          </dd>
          <dt className="text-ink-soft">Fase</dt>
          <dd>{PHASE[h.phase] ?? h.phase}</dd>
          <dt className="text-ink-soft">Ventana</dt>
          <dd>
            {formatDayShort(h.window.start)} {formatTime(h.window.start)} → {formatDayShort(h.window.end)} {formatTime(h.window.end)}
          </dd>
          <dt className="text-ink-soft">Intervalo</dt>
          <dd>{h.intervalSec ? `${Math.round(h.intervalSec / 6) / 10} min` : "—"}</dd>
          <dt className="text-ink-soft">Próximo refresco</dt>
          <dd>{h.nextRefreshAt ? formatTime(h.nextRefreshAt) : "—"}</dd>
          <dt className="text-ink-soft">Último OK</dt>
          <dd>{h.cache.fetchedAt ? `${formatTime(h.cache.fetchedAt)} (${formatAgo(now - Date.parse(h.cache.fetchedAt))})` : "nunca"}</dd>
          <dt className="text-ink-soft">Usado</dt>
          <dd>{h.cache.providerUsed ?? "—"}</dd>
          <dt className="text-ink-soft">Consultas tot.</dt>
          <dd className="font-mono">{h.cache.totalProviderCalls}</dd>
          <dt className="text-ink-soft">Base</dt>
          <dd>{h.db === "postgres" ? "Postgres (Supabase)" : "PGlite (local)"}</dd>
          <dt className="text-ink-soft">Cron externo</dt>
          <dd>
            {!h.cronConfigured
              ? "sin configurar (opcional)"
              : h.cronLastAt
                ? `último llamado ${formatTime(h.cronLastAt)} (${formatAgo(now - Date.parse(h.cronLastAt))})`
                : "configurado, todavía sin llamadas"}
          </dd>
        </dl>
        {err && (
          <div className="mt-3 rounded-xl border-2 border-sello bg-sello/10 p-3 text-[0.9rem]">
            <p className="font-bold text-sello">Último error ({formatTime(err.at)}): {err.kind}</p>
            <p>{err.message}</p>
            <p className="text-ink-soft mt-1">
              Fallas seguidas: {h.cache.consecutiveFailures}
              {h.cache.nextAllowedAt && ` · reintenta desde ${formatTime(h.cache.nextAllowedAt)}`}
            </p>
          </div>
        )}
        <button className="btn btn-ink w-full mt-4" onClick={() => act({ action: "refreshNow" }, "Refresco pedido")}>
          ↻ Refrescar ahora
        </button>
        <p className="text-[0.8rem] text-ink-soft mt-1">Respeta ventana, cupo y pausa (no gasta de más).</p>
      </Card>

      <Card title="Interruptor de emergencia">
        <Toggle
          label="Pausar API (todo manual)"
          hint="Corta TODAS las consultas. El tracker queda en el último estado y lo manejás vos."
          checked={ov.control.apiPaused}
          onChange={(v) => act({ action: "pauseApi", paused: v }, v ? "API pausada" : "API reactivada")}
        />
      </Card>

      {channel === "live" && (
        <Card title="Cupo de consultas (hora Argentina)">
          <div className="space-y-3">
            <Bar label="Hoy" value={h.usage.day} max={h.usage.dailyCap} />
            <Bar label="Este mes" value={h.usage.month} max={h.usage.monthlyCap} />
            <Bar label="Pruebas hoy" value={h.usage.testDay} max={h.usage.testCap} />
          </div>
          <p className="text-[0.85rem] text-ink-soft mt-2">Quedan {h.usage.remaining} consultas disponibles.</p>
        </Card>
      )}

      {channel === "live" && <ProviderTest />}

      <Card title="Últimas consultas">
        {h.logs.length === 0 ? (
          <p className="text-ink-soft">Ninguna todavía (es normal antes del día del vuelo).</p>
        ) : (
          <ul className="space-y-1.5 text-[0.82rem] font-mono">
            {h.logs.map((l, i) => (
              <li key={i} className={l.ok ? "" : "text-sello"}>
                {formatTime(l.at)} {l.ok ? "✓" : "✗"} {l.provider} · {l.message}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Datos crudos del vuelo (cache)">
        <pre className="text-[0.72rem] overflow-x-auto whitespace-pre-wrap break-all">{JSON.stringify(h.cache.legs, null, 1)}</pre>
      </Card>
    </div>
  );
}

function ProviderTest() {
  const { toast, refresh } = useAdmin();
  const [ident, setIdent] = useState("XYZ1234");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [provider, setProvider] = useState<"aeroapi" | "airlabs">("aeroapi");
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<string | null>(null);
  async function run() {
    setBusy(true);
    setOut(null);
    try {
      const r = await api<{ ok: boolean; data?: unknown; error?: string }>("/api/admin/provider-test", { body: { ident, date, provider } });
      setOut(r.ok ? JSON.stringify(r.data, null, 1) : `Error: ${r.error}`);
      refresh();
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card title="Probar proveedor (checklist pre-evento)">
      <p className="text-[0.85rem] text-ink-soft mb-3">Hace UNA consulta real a cualquier vuelo de hoy (tope bajo diario). Ignora la ventana a propósito.</p>
      <div className="grid grid-cols-2 gap-2">
        <input className="field font-mono" value={ident} onChange={(e) => setIdent(e.target.value.toUpperCase())} aria-label="Vuelo (ICAO, ej. XYZ1234)" />
        <input className="field" type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Fecha" />
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {(["aeroapi", "airlabs"] as const).map((p) => (
          <button key={p} onClick={() => setProvider(p)} className={`min-h-[44px] rounded-lg border-2 font-bold ${provider === p ? "border-ink bg-sol" : "border-ink/25"}`}>
            {p}
          </button>
        ))}
      </div>
      <button className="btn btn-ink w-full mt-3" disabled={busy} onClick={run}>
        {busy ? "Consultando…" : "Hacer 1 consulta"}
      </button>
      {out && <pre className="mt-3 text-[0.72rem] overflow-x-auto whitespace-pre-wrap break-all bg-paper rounded-lg p-2">{out}</pre>}
    </Card>
  );
}
