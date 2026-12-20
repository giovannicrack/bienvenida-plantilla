"use client";

import { useState } from "react";
import type { adminActivities } from "@/lib/admin";
import { usePoll } from "@/lib/client/hooks";
import { formatDayShort, formatTime } from "@/lib/time";
import { Spinner } from "../postal";
import { useConfig } from "../config-context";
import { Card, Toggle, useAdmin, type Overview } from "./admin-app";

type Acts = Awaited<ReturnType<typeof adminActivities>>;

export function AdminActivities() {
  const { data, refresh } = usePoll<Acts>("/api/admin/activities", 15000);
  if (!data) return <Spinner label="Cargando actividades" />;
  return <ActivitiesBody data={data} refresh={refresh} />;
}

function ActivitiesBody({ data, refresh }: { data: Acts; refresh: () => void }) {
  const { act } = useAdmin();
  const [drive, setDrive] = useState(() => data.settings.driveFolderUrl || data.driveDefault || "");
  const [qJson, setQJson] = useState(() => JSON.stringify(data.settings.quizQuestions ?? data.quizDefault, null, 2));
  const [newQ, setNewQ] = useState({ question: "", options: "Para mí sí, Para mí no", points: 100 });

  const run = async (payload: Record<string, unknown>, msg?: string) => {
    await act(payload, msg);
    refresh();
  };
  const s = data.settings;

  return (
    <div>
      <Card title="Interruptores">
        {data.quizEnabled && (
          <Toggle label="Quiz abierto" checked={s.quizOpen} onChange={(v) => run({ action: "settings", quizOpen: v }, v ? "Quiz abierto" : "Quiz cerrado")} />
        )}
        <Toggle
          label="Bingo en juego"
          hint="Prendelo cuando llegue: recién ahí los invitados pueden marcar su cartón"
          checked={s.bingoOpen}
          onChange={(v) => run({ action: "settings", bingoOpen: v }, v ? "¡Bingo en juego! 🎲" : "Bingo pausado")}
        />
        <Toggle
          label="Revelar muro"
          hint="Los invitados (y ella) ven todos los mensajes"
          checked={s.wallRevealed}
          onChange={(v) => run({ action: "settings", wallRevealed: v }, v ? "¡Muro revelado! 💌" : "Muro oculto")}
        />
        <Toggle
          label="Modo recuerdo"
          hint="Congela el tracker en ENTREGADO, revela todo y deja la web como souvenir (sin registro)"
          checked={s.recuerdo}
          onChange={(v) => (!v || confirm("¿Pasar la web a modo recuerdo?")) && run({ action: "settings", recuerdo: v }, v ? "Modo recuerdo activado" : "Modo recuerdo desactivado")}
        />
      </Card>

      <Card title="Bingo gallego">
        {(["lines", "full"] as const).map((k) => (
          <div key={k} className="mb-3">
            <p className="font-bold">{k === "lines" ? "🏁 Líneas" : "🏆 Bingos"}</p>
            {data.bingo[k].length === 0 ? (
              <p className="text-[0.88rem] text-ink-soft">Nadie todavía.</p>
            ) : (
              <ol className="mt-1 space-y-1">
                {data.bingo[k].map((w, i) => (
                  <li key={w.name + w.at} className="flex items-center justify-between gap-2 text-[0.92rem]">
                    <span>
                      {i + 1}. {w.name} <span className="font-mono text-[0.78rem] text-ink-soft">{formatTime(w.at)}</span>
                    </span>
                    <button
                      className="text-sello underline min-h-[36px] text-[0.85rem]"
                      onClick={() => confirm(`¿Anular el cartón de ${w.name}? Pierde las marcas y los puntos del bingo.`) && run({ action: "bingoReset", guestId: w.guestId }, "Cartón anulado")}
                    >
                      Anular
                    </button>
                  </li>
                ))}
              </ol>
            )}
          </div>
        ))}
        <button
          className="w-full min-h-[44px] text-sello underline"
          onClick={() => confirm("¿Borrar las marcas, líneas y bingos de TODOS? (cada uno conserva su cartón)") && run({ action: "bingoReset" }, "Bingo reiniciado")}
        >
          Reiniciar bingo de todos
        </button>
      </Card>

      <Card title="Carpeta de fotos (Drive)">
        <input className="field" placeholder="https://drive.google.com/…" value={drive} onChange={(e) => setDrive(e.target.value)} />
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button className="btn btn-ink" onClick={() => run({ action: "settings", driveFolderUrl: drive || null }, "Link guardado")}>
            Guardar
          </button>
          <button className="btn btn-ghost" onClick={() => { setDrive(""); run({ action: "settings", driveFolderUrl: null }, "Vuelve al de config"); }}>
            Usar el de config
          </button>
        </div>
      </Card>

      {data.quizEnabled && (
      <Card title={`Quiz · ${data.quizAttempts.length} partidas`}>
        <ul className="divide-y divide-ink/10">
          {data.quizAttempts.map((a) => (
            <li key={a.guest_id} className="flex items-center justify-between py-2 gap-2">
              <span>
                <b>{a.name}</b> · {a.score} pts {a.finished ? "" : `(pregunta ${a.current_index + 1})`}
              </span>
              <button className="text-sello underline min-h-[40px]" onClick={() => confirm(`¿Resetear la partida de ${a.name}?`) && run({ action: "quizReset", guestId: a.guest_id }, "Partida reseteada")}>
                Resetear
              </button>
            </li>
          ))}
        </ul>
        <button className="mt-2 text-sello underline min-h-[40px]" onClick={() => confirm("¿Resetear TODAS las partidas?") && run({ action: "quizReset", guestId: null }, "Quiz reseteado")}>
          Resetear todas
        </button>
        <details className="mt-3">
          <summary className="font-bold cursor-pointer min-h-[40px]">Editar preguntas (JSON)</summary>
          <p className="text-[0.82rem] text-ink-soft my-2">Formato: [{"{"}&quot;q&quot;: &quot;…&quot;, &quot;options&quot;: [&quot;A&quot;,&quot;B&quot;,&quot;C&quot;,&quot;D&quot;], &quot;correct&quot;: 0{"}"}] (correct empieza en 0)</p>
          <textarea className="field font-mono text-[0.75rem] min-h-[260px]" value={qJson} onChange={(e) => setQJson(e.target.value)} />
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button
              className="btn btn-ink"
              onClick={() => {
                try {
                  run({ action: "quizQuestions", questions: JSON.parse(qJson) }, "Preguntas guardadas");
                } catch {
                  alert("El JSON tiene un error de formato");
                }
              }}
            >
              Guardar
            </button>
            <button className="btn btn-ghost" onClick={() => { setQJson(JSON.stringify(data.quizDefault, null, 2)); run({ action: "quizQuestions", questions: null }, "Vuelven las de config"); }}>
              Usar las de config
            </button>
          </div>
        </details>
      </Card>
      )}

      <Card title="Predicciones">
        <div className="space-y-4">
          {data.predictions.map((p) => (
            <div key={p.id} className="rounded-xl border-2 border-ink/20 p-3">
              <p className="font-bold">{p.question}</p>
              <p className="label-mono text-ink-soft mt-1">
                {p.status === "resolved" ? "resuelta" : p.status === "closed" ? "cerrada" : "abierta"} · {p.points} pts
              </p>
              <p className="text-[0.85rem] mt-2">Resolver con:</p>
              <div className="mt-1 flex flex-wrap gap-2">
                {p.options.map((o) => (
                  <button
                    key={o.id}
                    onClick={() => confirm(`¿Resolver con "${o.label}"? Suma ${p.points} pts a quienes lo votaron.`) && run({ action: "prediction", op: "resolve", id: p.id, option: o.id }, "Resuelta 🎯")}
                    className={`min-h-[44px] rounded-lg border-2 px-3 font-semibold ${p.correct_option === o.id ? "border-ink bg-yerba text-card" : "border-ink/25"}`}
                  >
                    {o.label} ({p.counts[o.id] ?? 0})
                  </button>
                ))}
              </div>
              <div className="mt-2 flex gap-4 text-[0.88rem]">
                {p.status !== "open" ? (
                  <button className="underline min-h-[40px]" onClick={() => run({ action: "prediction", op: "status", id: p.id, status: "open" }, "Reabierta")}>
                    Reabrir
                  </button>
                ) : (
                  <button className="underline min-h-[40px]" onClick={() => run({ action: "prediction", op: "status", id: p.id, status: "closed" }, "Cerrada")}>
                    Cerrar votación
                  </button>
                )}
                <button className="underline text-sello min-h-[40px]" onClick={() => confirm("¿Borrar esta predicción y sus votos?") && run({ action: "prediction", op: "delete", id: p.id }, "Borrada")}>
                  Borrar
                </button>
              </div>
              {p.feed.filter((f) => f.comment).length > 0 && (
                <details className="mt-2">
                  <summary className="cursor-pointer text-[0.88rem] min-h-[36px]">Comentarios ({p.feed.filter((f) => f.comment).length})</summary>
                  <ul className="mt-1 space-y-1">
                    {p.feed
                      .filter((f) => f.comment)
                      .map((f) => (
                        <li key={f.guestId} className="flex items-start justify-between gap-2 text-[0.88rem]">
                          <span>
                            <b>{f.name}:</b> {f.comment}
                          </span>
                          <button className="text-sello shrink-0 min-h-[32px]" aria-label={`Borrar comentario de ${f.name}`} onClick={() => run({ action: "prediction", op: "deleteComment", id: p.id, guestId: f.guestId }, "Comentario borrado")}>
                            🗑
                          </button>
                        </li>
                      ))}
                  </ul>
                </details>
              )}
            </div>
          ))}
        </div>
        <div className="mt-4 rounded-xl bg-paper p-3 space-y-2">
          <p className="font-bold">Nueva predicción</p>
          <input className="field" placeholder="Pregunta" value={newQ.question} onChange={(e) => setNewQ({ ...newQ, question: e.target.value })} />
          <input className="field" placeholder="Opciones separadas por coma" value={newQ.options} onChange={(e) => setNewQ({ ...newQ, options: e.target.value })} />
          <input className="field" type="number" min={0} max={1000} value={newQ.points} onChange={(e) => setNewQ({ ...newQ, points: Number(e.target.value) })} aria-label="Puntos" />
          <button
            className="btn btn-ink w-full"
            disabled={!newQ.question.trim()}
            onClick={() => {
              const options = newQ.options.split(",").map((o) => o.trim()).filter(Boolean);
              if (options.length < 2) return alert("Poné al menos 2 opciones");
              run({ action: "prediction", op: "create", question: newQ.question, options, points: newQ.points }, "Predicción creada").then(() =>
                setNewQ({ question: "", options: "Para mí sí, Para mí no", points: 100 }),
              );
            }}
          >
            Crear
          </button>
        </div>
      </Card>

      <Card title={`Muro · ${data.wall.messages?.length ?? 0} mensajes`}>
        <ul className="space-y-3">
          {(data.wall.messages ?? []).map((m) => (
            <li key={m.id} className={`rounded-xl border-2 p-3 ${m.hidden ? "border-sello/50 opacity-60" : "border-ink/20"}`}>
              <p className="text-[0.9rem] whitespace-pre-wrap">
                {m.emoji} {m.text}
              </p>
              <p className="mt-1 font-bold text-[0.85rem]">— {m.name} {m.photo ? "· 📷" : ""}</p>
              <div className="mt-1 flex gap-4 text-[0.85rem]">
                <button className="underline min-h-[36px]" onClick={() => run({ action: "wall", op: m.hidden ? "show" : "hide", id: m.id }, m.hidden ? "Visible" : "Ocultado")}>
                  {m.hidden ? "Mostrar" : "Ocultar"}
                </button>
                <button className="underline text-sello min-h-[36px]" onClick={() => confirm("¿Borrar este mensaje?") && run({ action: "wall", op: "delete", id: m.id }, "Borrado")}>
                  Borrar
                </button>
              </div>
            </li>
          ))}
        </ul>
      </Card>

      <Card title="Ranking (top 10)">
        <ol className="space-y-1">
          {data.ranking.slice(0, 10).map((r, i) => (
            <li key={r.guest_id} className="flex justify-between text-[0.92rem]">
              <span>
                {i + 1}. {r.name}
              </span>
              <span className="font-mono">
                {r.total}{" "}
                <span className="text-ink-soft">
                  ({data.quizEnabled ? `${r.quiz}+` : ""}
                  {r.predictions}+{r.bingo})
                </span>
              </span>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}

const RSVP_LABEL = { yes: "Va", maybe: "Capaz", no: "No puede" } as const;
const STATUS_CHIP = {
  pending: { label: "Esperando", cls: "bg-sol" },
  approved: { label: "Aprobado", cls: "bg-yerba text-card" },
  rejected: { label: "Sin acceso", cls: "bg-sello text-card" },
} as const;

type GuestRow = Overview["guests"]["list"][number];

function guestLine(x: GuestRow) {
  return `${x.rsvp ? RSVP_LABEL[x.rsvp] : "sin respuesta"} · ${x.contact ?? "sin contacto"} · ${formatDayShort(x.created_at)} ${formatTime(x.created_at)}`;
}

/** Pedidos de ingreso sin revisar. Se muestra arriba de TODAS las pestañas. */
export function PendingGuests() {
  const { ov, act } = useAdmin();
  const pending = ov.guests.list.filter((g) => g.status === "pending");
  if (pending.length === 0) return null;
  return (
    <section className="mb-4 rounded-2xl border-2 border-ink bg-sol p-4 shadow-[3px_3px_0_var(--ink)]" aria-label="Pedidos de ingreso">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-[1.25rem] leading-tight">
          🛃 {pending.length === 1 ? "1 persona espera" : `${pending.length} personas esperan`} entrar
        </h2>
        {pending.length > 1 && (
          <button
            className="shrink-0 text-[0.85rem] font-bold underline min-h-[40px]"
            onClick={() => confirm(`¿Aprobar a las ${pending.length} personas?`) && act({ action: "approveAll" }, "Todos aprobados ✔")}
          >
            Aprobar todos
          </button>
        )}
      </div>
      <p className="text-[0.82rem] mt-1">Hasta que los apruebes no ven la dirección, el tracker ni nada de la fiesta.</p>
      <ul className="mt-3 space-y-2">
        {pending.map((x) => (
          <li key={x.id} className="rounded-xl border-2 border-ink bg-card p-3">
            <p className="font-bold">{x.display_name}</p>
            <p className="text-[0.8rem] text-ink-soft break-words">{guestLine(x)}</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button className="btn btn-yerba min-h-[44px] text-[0.95rem]" onClick={() => act({ action: "guestStatus", id: x.id, status: "approved" }, `${x.first_name} aprobado ✔`)}>
                Aprobar
              </button>
              <button
                className="btn btn-ghost min-h-[44px] text-[0.95rem]"
                onClick={() => confirm(`¿Rechazar a ${x.display_name}? No va a poder ver nada de la web.`) && act({ action: "guestStatus", id: x.id, status: "rejected" }, "Rechazado")}
              >
                Rechazar
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function AdminGuests() {
  const { ov, act, toast } = useAdmin();
  const name = useConfig().name;
  const g = ov.guests;
  const paraElla = typeof window !== "undefined" && g.paraEllaKey ? `${window.location.origin}/para-ella?k=${g.paraEllaKey}` : null;
  return (
    <div>
      <Card title="Confirmaciones">
        <div className="grid grid-cols-4 gap-2 text-center">
          {[
            { k: "Total", v: g.counts.total, bg: "bg-paper" },
            { k: "Van", v: g.counts.yes, bg: "bg-yerba text-card" },
            { k: "Capaz", v: g.counts.maybe, bg: "bg-sol" },
            { k: "No", v: g.counts.no, bg: "bg-paper-2" },
          ].map((x) => (
            <div key={x.k} className={`rounded-xl p-2 ${x.bg}`}>
              <p className="font-display text-[1.6rem] leading-none">{x.v}</p>
              <p className="text-[0.75rem] font-semibold mt-1">{x.k}</p>
            </div>
          ))}
        </div>
      </Card>
      <Card title="Control de acceso">
        <Toggle
          label="Aprobar cada ingreso a mano"
          hint={
            g.requireApproval
              ? "Activado: quien se registra queda en espera hasta que lo apruebes"
              : "Desactivado: cualquiera con el link entra y ve todo"
          }
          checked={g.requireApproval}
          onChange={(v) =>
            (v || confirm("Si lo apagás, cualquiera que tenga el link ve la dirección y el tracker. ¿Seguro?")) &&
            act({ action: "settings", requireApproval: v }, v ? "Aprobación activada 🔒" : "Aprobación desactivada")
          }
        />
        <p className="text-[0.85rem] text-ink-soft mt-1">
          {g.counts.approved} con acceso · {g.counts.pending} esperando · {g.counts.rejected} sin acceso
        </p>
        {paraElla && (
          <div className="mt-3 border-t-2 border-dashed border-ink/15 pt-3">
            <p className="font-bold">Link para {name}</p>
            <p className="text-[0.82rem] text-ink-soft">
              Abre el muro de mensajes sin registrarse (una vez revelado). Mandáselo sólo a ella: quien lo tenga, ve los mensajes.
            </p>
            <button
              className="btn btn-ghost w-full mt-2 text-[0.92rem]"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(paraElla);
                  toast("Link copiado ✔");
                } catch {
                  prompt("Copiá el link:", paraElla);
                }
              }}
            >
              Copiar link para ella
            </button>
          </div>
        )}
      </Card>
      <Card title="Empezar limpio" className="border-sello">
        <p className="text-[0.9rem]">
          Cuando termines de probar y <b>antes de mandar el link</b>: borra todos los invitados (con sus votos, mensajes, cartones y partidas),
          reinicia el tracker EN VIVO y vuelve a ocultar el muro. No toca el link de Drive, las preguntas ni la simulación.
        </p>
        <button
          className="btn btn-sello w-full mt-3"
          onClick={() => {
            const ok = prompt("Esto borra TODOS los invitados y su actividad. Escribí BORRAR para confirmar:");
            if (ok === "BORRAR") act({ action: "resetTestData", confirm: "BORRAR" }, "Todo limpio ✨");
          }}
        >
          🧹 Borrar datos de prueba
        </button>
      </Card>
      <Card title="Invitados registrados">
        {g.list.length === 0 && <p className="text-ink-soft text-[0.9rem]">Todavía no se registró nadie.</p>}
        <ul className="divide-y divide-ink/10">
          {g.list.map((x) => {
            const chip = STATUS_CHIP[x.status];
            return (
              <li key={x.id} className="py-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold truncate">
                      {x.display_name}{" "}
                      <span className={`ml-1 align-middle rounded-full border border-ink px-2 py-0.5 text-[0.68rem] font-bold ${chip.cls}`}>{chip.label}</span>
                    </p>
                    <p className="text-[0.8rem] text-ink-soft break-words">{guestLine(x)}</p>
                  </div>
                </div>
                <div className="mt-1 flex flex-wrap gap-x-4 text-[0.85rem]">
                  {x.status !== "approved" && (
                    <button className="text-yerba font-bold underline min-h-[36px]" onClick={() => act({ action: "guestStatus", id: x.id, status: "approved" }, `${x.first_name} aprobado ✔`)}>
                      Aprobar
                    </button>
                  )}
                  {x.status === "approved" && (
                    <button
                      className="underline min-h-[36px]"
                      onClick={() => confirm(`¿Quitarle el acceso a ${x.display_name}? Deja de ver la web al instante.`) && act({ action: "guestStatus", id: x.id, status: "rejected" }, "Acceso quitado")}
                    >
                      Quitar acceso
                    </button>
                  )}
                  {x.status === "pending" && (
                    <button className="underline min-h-[36px]" onClick={() => act({ action: "guestStatus", id: x.id, status: "rejected" }, "Rechazado")}>
                      Rechazar
                    </button>
                  )}
                  <button className="text-sello underline min-h-[36px]" onClick={() => confirm(`¿Borrar a ${x.display_name} y todo lo suyo?`) && act({ action: "deleteGuest", id: x.id }, "Invitado borrado")}>
                    Borrar
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}
