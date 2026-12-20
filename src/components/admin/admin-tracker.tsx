"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { formatTime, zonedParts } from "@/lib/time";
import { Card, useAdmin } from "./admin-app";

const STATE_LABEL: Record<string, string> = {
  AT_ORIGIN: "1 · En origen",
  AT_AIRPORT: "2 · Aeropuerto",
  DEPARTED: "3 · Despegó",
  IN_FLIGHT: "4 · En vuelo",
  CONNECTION: "4b · Conexión",
  LANDED: "5 · Aterrizó",
  LEFT_AIRPORT: "6 · Salió aerop.",
  ON_ROAD: "7 · En ruta",
  NEARBY: "8 · Cerca",
  ARRIVED: "9 · Entregado",
};

const QUICK = ["Paramos a tomar un cafecito ☕", "Hay un poco de tráfico 🚦", "Ya pasamos el peaje 🛣️", "Ya casi, ya casi 🥹", "Valijas recuperadas 🧳"];

export function AdminTracker() {
  const { ov, act, channel } = useAdmin();
  const st = ov.state;
  const [msg, setMsg] = useState("");
  const [eta, setEta] = useState("");
  const [gpsBusy, setGpsBusy] = useState(false);
  const [gpsInfo, setGpsInfo] = useState<string | null>(null);
  const manual = st.stateSource === "manual";

  async function gps() {
    if (!("geolocation" in navigator)) return setGpsInfo("Este navegador no tiene geolocalización.");
    setGpsBusy(true);
    setGpsInfo("Buscando tu ubicación…");
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const r = await act({ action: "gps", lat: pos.coords.latitude, lon: pos.coords.longitude }, "Ubicación actualizada 📍");
        const road = r?.road as { label: string; minutesRemaining: number; source: string } | undefined;
        setGpsInfo(road ? `Cerca de ${road.label}, faltan ~${road.minutesRemaining} min (${road.source === "osrm" ? "ruteo OSRM" : "línea recta"})` : null);
        setGpsBusy(false);
      },
      (err) => {
        setGpsInfo(`No pude leer la ubicación: ${err.message}. Usá las localidades.`);
        setGpsBusy(false);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 },
    );
  }

  function setManualEta() {
    if (!/^\d{2}:\d{2}$/.test(eta)) return;
    const now = Date.parse(st.now);
    const p = zonedParts(now);
    let iso = `${p.year}-${p.month}-${p.day}T${eta}:00-03:00`;
    if (Date.parse(iso) < now - 6 * 3600_000) iso = new Date(Date.parse(iso) + 24 * 3600_000).toISOString(); // es mañana
    act({ action: "eta", iso: new Date(iso).toISOString() }, `ETA fijada: ${eta}`);
  }

  const currentLocality = st.road?.mode === "locality" ? st.road.localityIndex : null;

  return (
    <div>
      <Card className={st.state === "ARRIVED" ? "bg-sol" : ""}>
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="label-mono text-ink-soft">Estado {manual ? "· MANUAL" : st.stateSource === "recuerdo" ? "· RECUERDO" : "· automático"}</p>
            <p className="font-display text-[1.7rem] leading-tight">{st.headline}</p>
          </div>
          <span className="font-mono text-[0.75rem] rounded bg-ink text-card px-2 py-1">{st.state}</span>
        </div>
        <p className="mt-1 text-ink-soft">{st.detail}</p>
        <div className="mt-3 grid grid-cols-2 gap-2 text-[0.9rem]">
          <p>
            <span className="label-mono text-ink-soft block">Aterriza</span>
            <b className="font-mono">{formatTime(st.eta.landing)}</b>
          </p>
          <p>
            <span className="label-mono text-ink-soft block">Llega a destino</span>
            <b className="font-mono">{formatTime(st.eta.venue)}</b>
          </p>
        </div>
        {st.issue && <p className="mt-2 font-bold text-sello">⚠ {st.issue}</p>}
        {st.estimated && <p className="mt-2 text-[0.85rem] text-ink-soft">Estimado por horario (sin datos frescos de la API).</p>}
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button className="btn btn-ghost" onClick={() => act({ action: "step", dir: -1 }, "Estado anterior")}>
            ◀ Anterior
          </button>
          <button className="btn btn-ghost" onClick={() => act({ action: "step", dir: 1 }, "Estado siguiente")}>
            Siguiente ▶
          </button>
        </div>
        {manual && (
          <button className="btn btn-celeste w-full mt-2" onClick={() => act({ action: "auto" }, "Volviste a automático")}>
            ↺ Volver a automático
          </button>
        )}
        {channel === "sim" && (
          <Link href="/admin/preview" target="_blank" className="block mt-3 text-center underline underline-offset-4 min-h-[40px]">
            Ver como invitado (simulación) ↗
          </Link>
        )}
      </Card>

      <ShareUpdate key={st.state} />

      <button className="btn btn-sello w-full min-h-[64px] text-lg mb-4" onClick={() => act({ action: "leftAirport" }, "¡Salieron del aeropuerto!")}>
        🚗 Salimos del aeropuerto
      </button>

      <Card title="En ruta · tocá por dónde van">
        <div className="grid gap-2">
          {ov.route.map((r, i) => (
            <button
              key={r.name + i}
              onClick={() => act({ action: "locality", index: i }, `Pasando por ${r.name}`)}
              className={`flex items-center justify-between min-h-[52px] rounded-xl border-2 px-4 text-left font-bold ${
                currentLocality === i ? "border-ink bg-sol shadow-[3px_3px_0_var(--ink)]" : "border-ink/25 bg-card"
              }`}
            >
              <span>{r.name}</span>
              <span className="font-mono text-[0.85rem] text-ink-soft">~{r.minutesToDestination} min</span>
            </button>
          ))}
        </div>
        <button className="btn btn-celeste w-full mt-3 min-h-[56px]" onClick={gps} disabled={gpsBusy}>
          📍 Actualizar mi ubicación
        </button>
        {gpsInfo && <p className="mt-2 text-[0.92rem] font-semibold">{gpsInfo}</p>}
        <AutoGps state={st.state} />
        {st.road && (
          <p className="mt-2 text-[0.85rem] text-ink-soft">
            Último dato: {st.road.label} · ~{st.road.minutesRemaining} min · {formatTime(st.road.at)}
          </p>
        )}
      </Card>

      <Card title="Mensaje en el tracker">
        <div className="flex flex-wrap gap-2 mb-3">
          {QUICK.map((q) => (
            <button key={q} onClick={() => setMsg(q)} className="rounded-full border-2 border-ink/25 px-3 py-1.5 text-[0.85rem] bg-paper">
              {q}
            </button>
          ))}
        </div>
        <input className="field" maxLength={200} placeholder="Escribí un mensaje…" value={msg} onChange={(e) => setMsg(e.target.value)} />
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button className="btn btn-ink" disabled={!msg.trim()} onClick={() => act({ action: "message", text: msg }, "Mensaje publicado").then(() => setMsg(""))}>
            Publicar
          </button>
          <button className="btn btn-ghost" onClick={() => act({ action: "message", text: null }, "Mensaje borrado")}>
            Borrar actual
          </button>
        </div>
        {st.message && <p className="mt-2 text-[0.9rem]">Actual: “{st.message.text}”</p>}
      </Card>

      <Card title="ETA manual (pisa la estimación)">
        <div className="flex gap-2">
          <input className="field" type="time" value={eta} onChange={(e) => setEta(e.target.value)} aria-label="Hora estimada de llegada" />
          <button className="btn btn-ink" disabled={!eta} onClick={setManualEta}>
            Fijar
          </button>
        </div>
        {ov.control.etaOverride && (
          <button className="mt-2 underline min-h-[40px]" onClick={() => act({ action: "eta", iso: null }, "ETA automática")}>
            Quitar ETA manual ({formatTime(ov.control.etaOverride)})
          </button>
        )}
      </Card>

      <button className="btn btn-yerba w-full min-h-[72px] text-xl mb-4" onClick={() => act({ action: "arrived" }, "🎉 ¡ENTREGADO!")}>
        🎉 ¡ENTREGADO!
      </button>

      <Card title="Forzar cualquier estado">
        <div className="grid grid-cols-2 gap-2">
          {ov.states.map((s) => (
            <button
              key={s}
              onClick={() => act({ action: "setState", state: s }, `Forzado: ${STATE_LABEL[s]}`)}
              className={`min-h-[48px] rounded-xl border-2 px-2 text-[0.88rem] font-bold ${st.state === s ? "border-ink bg-sol" : "border-ink/25 bg-card"}`}
            >
              {STATE_LABEL[s]}
            </button>
          ))}
        </div>
        <button
          className="mt-4 w-full min-h-[44px] text-sello underline"
          onClick={() => {
            if (confirm("¿Reiniciar el tracker de este canal? (borra estado manual, mensaje, ruta e historial)")) act({ action: "resetTracker" }, "Tracker reiniciado");
          }}
        >
          Reiniciar tracker de {channel === "sim" ? "la simulación" : "EN VIVO"}
        </button>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 📣 Avisar al grupo: arma el texto del momento y lo abre en WhatsApp.
// ---------------------------------------------------------------------------

const SHARE_EMOJI: Record<string, string> = {
  AT_ORIGIN: "🧳",
  AT_AIRPORT: "🛂",
  DEPARTED: "🛫",
  IN_FLIGHT: "✈️",
  CONNECTION: "🔁",
  LANDED: "🛬",
  LEFT_AIRPORT: "🚗",
  ON_ROAD: "🛣️",
  NEARBY: "📍",
  ARRIVED: "🎉",
};
const BEFORE_LANDING = ["AT_ORIGIN", "AT_AIRPORT", "DEPARTED", "IN_FLIGHT", "CONNECTION"];

function shareText(st: ReturnType<typeof useAdmin>["ov"]["state"], url: string): string {
  const norm = (t: string) => t.toLowerCase().replace(/[¡!¿?.]/g, "").trim();
  // Si el detalle ya arranca con el titular ("En tránsito" → "En tránsito sobre el Atlántico."), va sólo el detalle.
  const dup = Boolean(st.detail) && norm(st.detail).startsWith(norm(st.headline));
  const lines = [`${SHARE_EMOJI[st.state] ?? "📦"} ${dup ? st.detail : st.headline}`];
  if (st.detail && !dup) lines.push(st.detail);
  if (BEFORE_LANDING.includes(st.state) && st.eta.landing) lines.push(`Aterriza a las ${formatTime(st.eta.landing)}`);
  else if (st.state !== "ARRIVED" && st.eta.venue) lines.push(`Llega a las ${formatTime(st.eta.venue)}`);
  if (st.message?.text) lines.push(`💬 ${st.message.text}`);
  if (st.state !== "ARRIVED") lines.push("", `Seguilo en vivo 👉 ${url}`);
  return lines.join("\n");
}

/** Se monta con key={estado}: al cambiar de estado se rearma el texto (y se pierden las ediciones viejas). */
function ShareUpdate() {
  const { ov, toast, channel } = useAdmin();
  const [text, setText] = useState(() => shareText(ov.state, `${window.location.origin}/tracker`));
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      toast("Texto copiado 📋");
    } catch {
      toast("No pude copiar: seleccioná el texto a mano", "err");
    }
  }
  return (
    <Card title="📣 Avisar al grupo">
      <p className="text-[0.85rem] text-ink-soft mb-2">
        {channel === "sim" ? "SIMULACIÓN: es un texto de práctica, no lo mandes al grupo." : "Mandalo al grupo de la familia en cada momento clave. Podés editarlo antes."}
      </p>
      <textarea className="field min-h-[132px] text-[0.92rem]" value={text} onChange={(e) => setText(e.target.value)} aria-label="Texto del aviso" />
      <div className="mt-2 grid grid-cols-[1fr_auto] gap-2">
        <a
          className="btn btn-whatsapp w-full"
          href={`https://wa.me/?text=${encodeURIComponent(text)}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          Enviar por WhatsApp
        </a>
        <button className="btn btn-ghost" onClick={copy}>
          Copiar
        </button>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// 📡 Ubicación automática: manda la posición cada 2 min y mantiene la pantalla prendida.
// ---------------------------------------------------------------------------

const AUTO_GPS_EVERY_MS = 120_000;
const ROAD_STATES = ["LEFT_AIRPORT", "ON_ROAD", "NEARBY"];

function AutoGps({ state }: { state: string }) {
  const { act } = useAdmin();
  const [on, setOn] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const last = useRef<GeolocationPosition | null>(null);
  const allowed = ROAD_STATES.includes(state);
  const active = on && allowed;

  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let sentOnce = false;
    let lock: WakeLockSentinel | null = null;
    const getLock = () => {
      navigator.wakeLock
        ?.request("screen")
        .then((l) => (lock = l))
        .catch(() => {});
    };
    const onVisible = () => document.visibilityState === "visible" && getLock();
    const send = async () => {
      const p = last.current;
      if (!p || stopped) return;
      const r = await act({ action: "gps", lat: p.coords.latitude, lon: p.coords.longitude });
      const road = r?.road as { label: string; minutesRemaining: number } | null | undefined;
      if (!stopped)
        setInfo(r === null ? "No se pudo enviar; reintenta en 2 min." : road ? `Enviada ${formatTime(Date.now())} · cerca de ${road.label}, faltan ~${road.minutesRemaining} min` : `Enviada ${formatTime(Date.now())}`);
    };
    getLock();
    document.addEventListener("visibilitychange", onVisible);
    const watch = navigator.geolocation?.watchPosition(
      (p) => {
        last.current = p;
        if (!sentOnce) {
          sentOnce = true;
          send();
        }
      },
      (err) => !stopped && setInfo(`No pude leer la ubicación: ${err.message}`),
      { enableHighAccuracy: true, maximumAge: 30_000, timeout: 20_000 },
    );
    const timer = setInterval(send, AUTO_GPS_EVERY_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
      if (watch !== undefined) navigator.geolocation.clearWatch(watch);
      document.removeEventListener("visibilitychange", onVisible);
      lock?.release().catch(() => {});
    };
  }, [active, act]);

  return (
    <div className={`mt-3 rounded-xl border-2 p-3 ${active ? "border-yerba bg-yerba/10" : "border-ink/20"}`}>
      <label className="flex items-center justify-between gap-3 min-h-[44px] font-bold">
        <span>📡 Ubicación automática (cada 2 min)</span>
        <input
          type="checkbox"
          className="w-6 h-6 accent-[var(--yerba)]"
          checked={on}
          disabled={!allowed && !on}
          onChange={(e) => {
            setOn(e.target.checked);
            setInfo(e.target.checked ? "Buscando tu ubicación…" : null);
          }}
        />
      </label>
      <p className="text-[0.82rem] text-ink-soft">
        {!allowed
          ? state === "ARRIVED"
            ? "Apagada: ya llegaron 🎉"
            : "Se habilita cuando tocás “Salimos del aeropuerto”."
          : "Dejá esta pantalla abierta: el celu no se bloquea y la ubicación se manda sola. Se apaga al tocar ¡ENTREGADO!"}
      </p>
      {active && info && <p className="mt-1 text-[0.9rem] font-semibold">{info}</p>}
    </div>
  );
}

const SPEEDS = [1, 10, 60, 240, 600];

export function AdminSim() {
  const { ov, act } = useAdmin();
  const sim = ov.sim;
  if (!sim) return null;
  const reached = new Set(ov.control.history.map((h) => h.state));
  const all = ov.states;
  return (
    <div>
      <Card title="Reloj simulado">
        <p className="font-mono text-[2rem] font-bold leading-none">{formatTime(ov.state.now)}</p>
        <p className="text-ink-soft mt-1">
          {sim.running ? `▶ corriendo a ${sim.speed}×` : "⏸ en pausa"} · escenario “{sim.scenario}”
        </p>
        <div className="mt-4 grid grid-cols-3 gap-2">
          <button className="btn btn-sello" onClick={() => act({ action: "sim", op: "start" }, "Simulación en marcha")} disabled={sim.running}>
            ▶ Iniciar
          </button>
          <button className="btn btn-ghost" onClick={() => act({ action: "sim", op: "pause" }, "Pausa")} disabled={!sim.running}>
            ⏸ Pausa
          </button>
          <button className="btn btn-ghost" onClick={() => confirm("¿Reiniciar la simulación desde el principio?") && act({ action: "sim", op: "reset" }, "Simulación reiniciada")}>
            ⟲ Reiniciar
          </button>
        </div>
        <p className="label-mono text-ink-soft mt-4">Velocidad</p>
        <div className="mt-2 grid grid-cols-5 gap-1.5">
          {SPEEDS.map((s) => (
            <button
              key={s}
              onClick={() => act({ action: "sim", op: "speed", speed: s }, `Velocidad ${s}×`)}
              className={`min-h-[44px] rounded-lg border-2 font-mono font-bold ${sim.speed === s ? "border-ink bg-sol" : "border-ink/25"}`}
            >
              {s}×
            </button>
          ))}
        </div>
        <p className="text-[0.8rem] text-ink-soft mt-2">60× = 1 hora de vuelo por minuto.</p>
        <div className="mt-3 grid grid-cols-3 gap-2">
          {[30, 120, 360].map((m) => (
            <button key={m} className="btn btn-ghost text-[0.9rem]" onClick={() => act({ action: "sim", op: "jump", minutes: m }, `+${m} min`)}>
              +{m >= 60 ? `${m / 60} h` : `${m} min`}
            </button>
          ))}
        </div>
      </Card>

      <Card title="Escenario">
        <div className="grid gap-2">
          {[
            { id: "directo", t: "Directo", d: "El vuelo configurado, con 25 min de demora y ETA que cambia." },
            { id: "escala", t: "Con escala", d: "Agrega una conexión ficticia para ensayar el estado “En conexión”." },
            { id: "fallas", t: "Con fallas de API", d: "1 de cada 3 consultas falla: probá el backoff y el cartel de “última actualización”." },
          ].map((s) => (
            <button
              key={s.id}
              onClick={() => confirm(`¿Cambiar a "${s.t}"? Reinicia la simulación.`) && act({ action: "sim", op: "scenario", scenario: s.id }, `Escenario: ${s.t}`)}
              className={`text-left rounded-xl border-2 p-3 ${sim.scenario === s.id ? "border-ink bg-sol" : "border-ink/25"}`}
            >
              <span className="font-bold block">{s.t}</span>
              <span className="text-[0.85rem] text-ink-soft">{s.d}</span>
            </button>
          ))}
        </div>
      </Card>

      <Card title={`Ensayo general · ${all.filter((s) => reached.has(s)).length}/${all.length} estados`}>
        <ol className="grid grid-cols-2 gap-1.5">
          {all.map((s) => (
            <li key={s} className={`rounded-lg px-2 py-1.5 text-[0.85rem] font-semibold ${reached.has(s) ? "bg-yerba text-card" : "bg-paper text-ink-soft"}`}>
              {reached.has(s) ? "✓ " : "○ "}
              {STATE_LABEL[s]}
            </li>
          ))}
        </ol>
        <p className="text-[0.85rem] text-ink-soft mt-3">
          Los estados 1–5 avanzan solos con el reloj. Del 6 al 9 los manejás vos desde la pestaña Tracker (con SIMULACIÓN activa), igual que el día del evento.
        </p>
      </Card>
    </div>
  );
}
