"use client";

import { useState } from "react";
import Link from "next/link";
import { motion } from "motion/react";
import { api } from "@/lib/client/api";
import { usePoll } from "@/lib/client/hooks";
import { useConfig } from "./config-context";
import { useGuest } from "./guest-shell";
import { Postmark, SectionTitle, Spinner } from "./postal";

export interface WallMessage {
  id: string;
  guest_id: string;
  name?: string;
  text: string;
  emoji: string | null;
  photo: string | null;
  hidden?: boolean;
  created_at: string;
}

interface WallData {
  revealed: boolean;
  count: number | null;
  mine: WallMessage | null;
  messages: WallMessage[] | null;
  emojis: string[];
  maxLength: number;
  allowPhoto: boolean;
}

/** Achica la foto en el celular antes de subirla (JPEG ~640px). */
async function shrink(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const max = 640;
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    let q = 0.75;
    let out = canvas.toDataURL("image/jpeg", q);
    while (out.length > 250_000 && q > 0.35) {
      q -= 0.1;
      out = canvas.toDataURL("image/jpeg", q);
    }
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function Wall() {
  const c = useConfig();
  const { guest } = useGuest();
  const { data, setData, error } = usePoll<WallData>("/api/wall", 30000);

  if (!data) return error ? <p className="text-sello font-semibold">{error.message}</p> : <Spinner label="Abriendo el buzón" />;

  return (
    <div className="space-y-5">
      <SectionTitle kicker="Muro de mensajes" title={`Para ${c.name}`} />

      <div className="relative rounded-[18px] border-2 border-ink bg-[#f3c7bd] p-5 overflow-hidden">
        <Postmark className="absolute -right-10 -top-3 rotate-[-8deg] opacity-60" size={70} center="BUZÓN" top="CORREO DE ABRAZOS" bottom="CABA" />
        <p className="font-display text-[2.6rem] leading-none">{data.count ?? "—"}</p>
        <p className="font-semibold mt-1">
          {data.count === 1 ? "mensaje guardado" : "mensajes guardados"} para {c.name}
        </p>
        {!data.revealed ? (
          <p className="text-[0.92rem] mt-2 text-ink/75">Están cerrados y sellados: se revelan en la fiesta 🤫</p>
        ) : (
          <Link href="/para-ella" className="btn btn-ink mt-4">
            Ver el muro completo →
          </Link>
        )}
      </div>

      {data.revealed && data.messages && !guest && <WallBoard messages={data.messages} />}
      {guest && <WallForm data={data} onSaved={(r) => setData({ ...data, ...r })} />}
    </div>
  );
}

function WallForm({ data, onSaved }: { data: WallData; onSaved: (d: WallData) => void }) {
  const c = useConfig();
  const [text, setText] = useState(data.mine?.text ?? "");
  const [emoji, setEmoji] = useState<string | null>(data.mine?.emoji ?? null);
  const [photo, setPhoto] = useState<string | null>(data.mine?.photo ?? null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return setMsg("Escribí algo lindo 🙂");
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<WallData>("/api/wall", { body: { text, emoji, photo } });
      setMsg("¡Guardado! 💌");
      onSaved(r);
    } catch (err) {
      setMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
      <form onSubmit={save} className="label-card p-5 space-y-4" aria-label="Tu mensaje">
        <p className="label-mono text-ink-soft">{data.mine ? "Tu mensaje (lo podés editar)" : "Tu mensaje"}</p>
        <label className="sr-only" htmlFor="wall-text">
          Mensaje
        </label>
        <textarea
          id="wall-text"
          className="field min-h-[140px] resize-y leading-relaxed"
          maxLength={data.maxLength}
          placeholder={`Escribile algo a ${c.name}…`}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <p className="text-right text-[0.75rem] text-ink-soft -mt-3">
          {text.length}/{data.maxLength}
        </p>
        <fieldset>
          <legend className="label-mono text-ink-soft">Un emoji</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {data.emojis.map((e) => (
              <button
                type="button"
                key={e}
                onClick={() => setEmoji(emoji === e ? null : e)}
                aria-pressed={emoji === e}
                className={`w-11 h-11 rounded-xl border-2 text-[1.3rem] transition ${emoji === e ? "border-ink bg-sol scale-110" : "border-ink/20 bg-card"}`}
              >
                {e}
              </button>
            ))}
          </div>
        </fieldset>
        {data.allowPhoto && (
          <div>
            <p className="label-mono text-ink-soft">Una foto (opcional)</p>
            <div className="mt-2 flex items-center gap-3">
              {photo ? (
                <div className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={photo} alt="Tu foto" className="w-24 h-24 object-cover rounded-lg border-2 border-ink" />
                  <button type="button" onClick={() => setPhoto(null)} className="absolute -top-2 -right-2 w-7 h-7 rounded-full bg-sello text-card font-bold" aria-label="Quitar foto">
                    ×
                  </button>
                </div>
              ) : null}
              <label className="btn btn-ghost cursor-pointer text-[0.95rem]">
                📷 {photo ? "Cambiar" : "Elegir foto"}
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    try {
                      setPhoto(await shrink(f));
                    } catch {
                      setMsg("No pudimos leer esa foto. Probá con otra.");
                    }
                  }}
                />
              </label>
            </div>
          </div>
        )}
        {msg && <p role="status" className="font-semibold">{msg}</p>}
        <button className="btn btn-sello w-full text-lg" disabled={busy}>
          {busy ? "Guardando…" : data.mine ? "Actualizar mensaje" : "Dejar mensaje 💌"}
        </button>
      </form>
  );
}

/** Layout tipo muro de recuerdos (postales). */
export function WallBoard({ messages }: { messages: WallMessage[] }) {
  const rots = ["-rotate-2", "rotate-1", "-rotate-1", "rotate-2", "rotate-0"];
  const tints = ["bg-card", "bg-[#fdf3d8]", "bg-[#e7f1fb]", "bg-[#fbe6e1]", "bg-[#eef5e4]"];
  return (
    <div className="columns-1 sm:columns-2 gap-4 [column-fill:_balance]">
      {messages.map((m, i) => (
        <motion.article
          key={m.id}
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-40px" }}
          className={`relative mb-5 break-inside-avoid rounded-[14px] border-2 border-ink p-4 shadow-[4px_4px_0_var(--ink)] ${rots[i % rots.length]} ${tints[i % tints.length]}`}
        >
          {m.photo && (
            <div className="stamp mb-3 rotate-1">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={m.photo} alt={`Foto de ${m.name ?? "un invitado"}`} className="w-full object-cover" loading="lazy" />
            </div>
          )}
          {m.emoji && <span className="absolute -top-4 -right-2 text-[2rem] rotate-12" aria-hidden>{m.emoji}</span>}
          <p className="whitespace-pre-wrap text-[1.04rem] leading-relaxed">{m.text}</p>
          <p className="mt-3 font-display text-[1.15rem] text-sello">— {m.name}</p>
        </motion.article>
      ))}
    </div>
  );
}
