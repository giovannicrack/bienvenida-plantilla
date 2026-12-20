import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { setGuestCookie } from "@/lib/auth";
import { loginByContact } from "@/lib/guests";
import { clientIp, fail, handle, rateLimit, readBody } from "@/lib/http";

/** "Ya me registré": alcanza con el celular (el nombre sólo si hay dos con el mismo número). */
export const POST = handle(async (req: NextRequest) => {
  await rateLimit(`login:${clientIp(req)}`, 10 * 60_000, 20);
  const body = await readBody(
    req,
    z.object({ contact: z.string().trim().min(6, "Poné tu celular").max(80), firstName: z.string().trim().max(40).optional().nullable() }),
  );
  const res = await loginByContact(body.contact, body.firstName);
  if (!res) return fail(404, "No encontramos ese celular. ¿Te registraste con otro número? Si es tu primera vez, tocá «Primera vez».");
  const response = NextResponse.json({ guest: res.guest, token: res.token }, { headers: { "cache-control": "no-store" } });
  setGuestCookie(response, res.token);
  return response;
});
