// Helpers para Route Handlers: respuestas JSON, validación, errores y rate limit.

import { connection, NextResponse, type NextRequest } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { getDb } from "./db";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public extra?: Record<string, unknown>,
  ) {
    super(message);
  }
}

const NO_STORE = { "cache-control": "no-store" };

export function ok(data: unknown, init: { headers?: Record<string, string>; status?: number } = {}) {
  return NextResponse.json(data, { status: init.status ?? 200, headers: { ...NO_STORE, ...init.headers } });
}

export function fail(status: number, error: string, extra?: Record<string, unknown>) {
  return NextResponse.json({ error, ...extra }, { status, headers: NO_STORE });
}

/** Lee y valida el body JSON. Exigir JSON también corta formularios cross-site (CSRF básico). */
export async function readBody<T>(req: NextRequest, schema: z.ZodType<T>): Promise<T> {
  const ct = req.headers.get("content-type") ?? "";
  if (!ct.includes("application/json")) throw new HttpError(415, "Se esperaba JSON");
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new HttpError(400, "JSON inválido");
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw new HttpError(400, first?.message ? `Dato inválido: ${first.path.join(".")} ${first.message}` : "Datos inválidos");
  }
  return parsed.data;
}

type Handler<C> = (req: NextRequest, ctx: C) => Promise<Response>;

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** ¿El pedido viene de OTRO sitio? (CSRF). Los navegadores mandan Sec-Fetch-Site y Origin;
 *  un script de servidor (cron, curl) no manda ninguno y no lleva cookies de nadie. */
export function isCrossSite(req: NextRequest): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return true;
  const origin = req.headers.get("origin");
  if (!origin) return false;
  if (origin === "null") return true;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? req.nextUrl.host;
  try {
    return new URL(origin).host !== host;
  } catch {
    return true;
  }
}

/** Envuelve un handler: errores conocidos → JSON lindo; desconocidos → 500 sin filtrar detalles. */
export function handle<C = unknown>(fn: Handler<C>): Handler<C> {
  return async (req, ctx) => {
    // Todo lo de /api es dinámico: que Next no intente prerenderizarlo en el build.
    await connection();
    try {
      if (!SAFE_METHODS.has(req.method) && isCrossSite(req)) {
        console.warn("[seguridad] pedido cross-site bloqueado", req.method, req.nextUrl.pathname, req.headers.get("origin"));
        throw new HttpError(403, "Pedido bloqueado por seguridad.");
      }
      return await fn(req, ctx);
    } catch (err) {
      unstable_rethrow(err);
      if (err instanceof HttpError) return fail(err.status, err.message, err.extra);
      console.error("[api]", req.method, req.nextUrl.pathname, err);
      return fail(500, "Algo falló de nuestro lado. Probá de nuevo en un ratito.");
    }
  };
}

export function clientIp(req: NextRequest): string {
  // En Vercel x-real-ip la pone la plataforma (no se puede falsificar desde el cliente).
  const real = req.headers.get("x-real-ip");
  if (real) return real.trim();
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return "local";
}

/** Rate limit persistente (sirve entre instancias serverless). Tira 429 si se pasa. */
export async function rateLimit(key: string, windowMs: number, max: number) {
  const db = await getDb();
  const rows = await db.query<{ ok: boolean }>("select recibida_rate_hit($1, $2, $3) as ok", [key, windowMs, max]);
  if (!rows[0]?.ok) throw new HttpError(429, "Vas muy rápido. Esperá un ratito y probá de nuevo.");
}

/** Cuántas veces se usó `key` en la ventana actual (sin sumar). */
export async function rateCount(key: string, windowMs: number): Promise<number> {
  const db = await getDb();
  const rows = await db.query<{ count: number }>(
    "select count from recibida_rate_limits where key = $1 and window_start >= clock_timestamp() - make_interval(secs => $2 / 1000.0)",
    [key, windowMs],
  );
  return rows[0]?.count ?? 0;
}

/** Suma una vez a `key` (para contar sólo los intentos fallidos). */
export async function rateBump(key: string, windowMs: number) {
  const db = await getDb();
  await db.query("select recibida_rate_hit($1, $2, $3)", [key, windowMs, 1_000_000]);
}

/** Texto de usuario: recorta, colapsa espacios raros y saca caracteres de control. */
export function cleanText(s: string, max: number, singleLine = false): string {
  let t = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
  if (singleLine) t = t.replace(/\s+/g, " ");
  else t = t.replace(/\n{3,}/g, "\n\n");
  return t.trim().slice(0, max);
}
