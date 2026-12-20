import { connection, NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { adminPin, clearAdminCookie, isAdmin, pinMatches, setAdminCookie } from "@/lib/auth";
import { clientIp, fail, handle, ok, rateBump, rateCount, rateLimit, readBody } from "@/lib/http";

// Anti fuerza bruta del PIN: se cuentan sólo los intentos FALLIDOS.
//  - por IP: 6 en 15 min
//  - en total (todas las IPs juntas): 25 por hora → frena un ataque repartido en muchas IPs.
// Una sesión de admin ya abierta (cookie de 7 días) no se ve afectada por el bloqueo.
const IP_WINDOW = 15 * 60_000;
const IP_MAX = 6;
const ALL_WINDOW = 60 * 60_000;
const ALL_MAX = 25;

export const GET = handle(async (req: NextRequest) => {
  await connection();
  return ok({ admin: isAdmin(req), configured: Boolean(adminPin()) });
});

export const POST = handle(async (req: NextRequest) => {
  const ip = clientIp(req);
  await rateLimit(`admin-login:${ip}`, 10 * 60_000, 30);
  const { pin } = await readBody(req, z.object({ pin: z.string().min(1).max(64) }));
  if (!adminPin()) return fail(500, "Falta configurar ADMIN_PIN");
  const [ipFails, allFails] = await Promise.all([rateCount(`admin-fail:${ip}`, IP_WINDOW), rateCount("admin-fail:*", ALL_WINDOW)]);
  if (ipFails >= IP_MAX) return fail(429, "Demasiados intentos con PIN incorrecto. Esperá 15 minutos.");
  if (allFails >= ALL_MAX) return fail(429, "El acceso de admin quedó bloqueado un rato por muchos intentos fallidos.");
  if (!pinMatches(pin)) {
    await Promise.all([rateBump(`admin-fail:${ip}`, IP_WINDOW), rateBump("admin-fail:*", ALL_WINDOW)]);
    console.warn("[seguridad] PIN de admin incorrecto", { ip, ipFails: ipFails + 1, allFails: allFails + 1 });
    // Un poco de demora: hace todavía más lento probar PINs a ciegas.
    await new Promise((r) => setTimeout(r, 600));
    const left = IP_MAX - ipFails - 1;
    return fail(401, left > 0 ? `PIN incorrecto (te quedan ${left} intentos)` : "PIN incorrecto. Esperá 15 minutos.");
  }
  const res = NextResponse.json({ admin: true }, { headers: { "cache-control": "no-store" } });
  setAdminCookie(res);
  return res;
});

export const DELETE = handle(async () => {
  const res = NextResponse.json({ admin: false });
  clearAdminCookie(res);
  return res;
});
