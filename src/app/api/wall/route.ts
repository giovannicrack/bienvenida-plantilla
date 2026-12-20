import { connection, type NextRequest } from "next/server";
import { z } from "zod";
import { approvedGuest, isAdmin, paraEllaKeyOk, requireGuest } from "@/lib/auth";
import { wallPost, wallState } from "@/lib/activities";
import { cfg } from "@/lib/event";
import { cleanText, fail, handle, HttpError, ok, rateLimit, readBody } from "@/lib/http";

const EMOJIS = ["❤️", "🥹", "🎉", "🫂", "✈️", "🧉", "🥳", "😂", "🌻", "💌", "🇦🇷", "🇪🇸"];

export const GET = handle(async (req: NextRequest) => {
  await connection();
  const guest = await approvedGuest(req);
  // La vista "para ella" se ve sin registrarse SÓLO con el link secreto que copia el admin.
  const keyOk = paraEllaKeyOk(req.nextUrl.searchParams.get("k"));
  if (!guest && !keyOk && !isAdmin(req)) {
    // Mismo mensaje que requireGuest: pendiente / rechazado / sin registrar.
    await requireGuest(req);
    return fail(401, "Primero registrate 🙂");
  }
  const state = await wallState(guest?.id ?? null);
  return ok({ ...state, honoree: cfg.guestOfHonor.fullName, emojis: EMOJIS, maxLength: cfg.wall.maxLength, allowPhoto: cfg.wall.allowPhoto });
});

export const POST = handle(async (req: NextRequest) => {
  const guest = await requireGuest(req);
  await rateLimit(`wall:${guest.id}`, 10 * 60_000, 15);
  const body = await readBody(
    req,
    z.object({
      text: z.string().min(1).max(2000),
      emoji: z.string().max(16).nullable().optional(),
      photo: z.string().max(300_000).nullable().optional(),
    }),
  );
  const text = cleanText(body.text, cfg.wall.maxLength);
  if (!text) throw new HttpError(400, "El mensaje está vacío");
  const emoji = body.emoji && EMOJIS.includes(body.emoji) ? body.emoji : null;
  let photo: string | null = null;
  if (body.photo && cfg.wall.allowPhoto) {
    if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(body.photo)) throw new HttpError(400, "Foto inválida");
    photo = body.photo;
  }
  await wallPost(guest.id, text, emoji, photo);
  return ok(await wallState(guest.id));
});
