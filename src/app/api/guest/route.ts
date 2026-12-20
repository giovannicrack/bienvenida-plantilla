import { connection, NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { clearGuestCookie, currentGuest, requireGuest, setGuestCookie } from "@/lib/auth";
import { normalizeContact, registerOrLogin, setRsvp } from "@/lib/guests";
import { cleanText, clientIp, handle, HttpError, ok, rateLimit, readBody } from "@/lib/http";
import { getSettings } from "@/lib/db/kv";
import { privateDetails } from "@/lib/public-config";

const rsvp = z.enum(["yes", "maybe", "no"]).nullable().optional();

/** ¿Quién soy? Estado de mi ingreso y, sólo si el admin me aprobó, los datos privados. */
export const GET = handle(async (req: NextRequest) => {
  await connection();
  const [guest, settings] = await Promise.all([currentGuest(req), getSettings()]);
  return ok({ guest, recuerdo: settings.recuerdo, details: guest?.status === "approved" ? privateDetails() : null });
});

/** Registro nuevo: nombre + celular (obligatorio, es con lo que después se vuelve a entrar).
 *  Si el celular ya está anotado → 409 "ya estás registrado/a" (no se duplica el pedido). */
export const POST = handle(async (req: NextRequest) => {
  await rateLimit(`reg:${clientIp(req)}`, 10 * 60_000, 20);
  const body = await readBody(
    req,
    z.object({
      firstName: z.string().trim().min(1, "Poné tu nombre").max(40),
      lastName: z.string().trim().max(40).optional().nullable(),
      contact: z.string().trim().max(40).optional().nullable(),
      rsvp,
    }),
  );
  const phone = normalizeContact(body.contact);
  if (!phone || phone.includes("@") || phone.length < 8) {
    throw new HttpError(400, "Poné tu número de celular (con característica), así después entrás sólo con eso.");
  }
  const res = await registerOrLogin({
    firstName: cleanText(body.firstName, 40, true),
    lastName: body.lastName ? cleanText(body.lastName, 40, true) || null : null,
    contact: phone,
    rsvp: body.rsvp ?? null,
  });
  const response = NextResponse.json({ guest: res.guest, token: res.token }, { headers: { "cache-control": "no-store" } });
  setGuestCookie(response, res.token);
  return response;
});

/** Cambiar confirmación de asistencia. */
export const PATCH = handle(async (req: NextRequest) => {
  const guest = await requireGuest(req);
  const body = await readBody(req, z.object({ rsvp: z.enum(["yes", "maybe", "no"]) }));
  return ok({ guest: await setRsvp(guest.id, body.rsvp) });
});

export const DELETE = handle(async () => {
  const response = NextResponse.json({ ok: true });
  clearGuestCookie(response);
  return response;
});
