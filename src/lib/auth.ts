// Identidad sin contraseñas.
//  - Invitados: token aleatorio en cookie httpOnly de larga duración (y copia en
//    localStorage para navegadores in-app que pierden cookies). En la base sólo
//    se guarda el hash del token.
//  - Admin: PIN (variable de entorno) → cookie firmada con HMAC.

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { getDb } from "./db";
import { HttpError } from "./http";

export const GUEST_COOKIE = "rcb_guest";
export const ADMIN_COOKIE = "rcb_admin";
const GUEST_MAX_AGE = 400 * 24 * 3600; // el máximo que aceptan los navegadores
const ADMIN_MAX_AGE = 7 * 24 * 3600;

export interface Guest {
  id: string;
  first_name: string;
  last_name: string | null;
  display_name: string;
  contact: string | null;
  rsvp: "yes" | "maybe" | "no" | null;
  /** pending = esperando que el admin lo apruebe; rejected = el admin le negó el acceso. */
  status: GuestStatus;
  created_at: string;
}

export type GuestStatus = "pending" | "approved" | "rejected";
export const GUEST_COLS = "id, first_name, last_name, display_name, contact, rsvp, status, created_at";

export const newToken = () => randomBytes(32).toString("base64url");
export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

/** Token estable por invitado: el mismo en todos sus dispositivos, así entrar desde otro
 *  navegador (p. ej. WhatsApp → Safari) no cierra la sesión del primero. Sin secreto, uno al azar. */
export function stableGuestToken(guestId: string): string {
  const secret = adminSecret();
  return secret ? createHmac("sha256", secret).update(`guest:${guestId}`).digest("base64url") : newToken();
}

const secure = () => process.env.NODE_ENV === "production";

export function setGuestCookie(res: NextResponse, token: string) {
  res.cookies.set(GUEST_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: secure(), path: "/", maxAge: GUEST_MAX_AGE });
}

export function clearGuestCookie(res: NextResponse) {
  res.cookies.set(GUEST_COOKIE, "", { httpOnly: true, sameSite: "lax", secure: secure(), path: "/", maxAge: 0 });
}

function guestToken(req: NextRequest): string | null {
  const t = req.cookies.get(GUEST_COOKIE)?.value || req.headers.get("x-guest-token");
  return t && t.length >= 20 && t.length <= 100 ? t : null;
}

export async function currentGuest(req: NextRequest): Promise<Guest | null> {
  const token = guestToken(req);
  if (!token) return null;
  const db = await getDb();
  const rows = await db.query<Guest>(
    `update recibida_guests set last_seen_at = now() where token_hash = $1
     returning ${GUEST_COLS}`,
    [hashToken(token)],
  );
  return rows[0] ?? null;
}

/** Invitado APROBADO por el admin (o null). Es lo único que habilita ver la info privada. */
export async function approvedGuest(req: NextRequest): Promise<Guest | null> {
  const g = await currentGuest(req);
  return g?.status === "approved" ? g : null;
}

export async function requireGuest(req: NextRequest): Promise<Guest> {
  const g = await currentGuest(req);
  if (!g) throw new HttpError(401, "Primero registrate 🙂");
  if (g.status === "pending") throw new HttpError(403, "Tu ingreso todavía está esperando la aprobación del organizador.", { status: g.status });
  if (g.status !== "approved") throw new HttpError(403, "No tenés acceso a esta web.", { status: g.status });
  return g;
}

/** Invitado aprobado o admin: lo que puede ver el tracker en vivo, el muro, etc. */
export async function requireViewer(req: NextRequest): Promise<Guest | null> {
  if (isAdmin(req)) return approvedGuest(req);
  return requireGuest(req);
}

/** Clave del link "para ella" (muro revelado sin registrarse): sólo la tiene el admin. */
export function paraEllaKey(): string | null {
  const secret = adminSecret();
  return secret ? createHmac("sha256", secret).update("para-ella").digest("base64url").slice(0, 24) : null;
}

export function paraEllaKeyOk(given: string | null): boolean {
  const expected = paraEllaKey();
  if (!expected || !given || given.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

const DEV = process.env.NODE_ENV !== "production";

export function adminPin(): string | null {
  return process.env.ADMIN_PIN || (DEV ? "1234" : null);
}

function adminSecret(): string | null {
  return process.env.ADMIN_SESSION_SECRET || (DEV ? "dev-secret-no-usar-en-produccion" : null);
}

export function pinMatches(pin: string): boolean {
  const expected = adminPin();
  if (!expected) return false;
  const a = createHash("sha256").update(pin).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

function sign(payload: string, secret: string) {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

export function setAdminCookie(res: NextResponse) {
  const secret = adminSecret();
  if (!secret) throw new HttpError(500, "Falta ADMIN_SESSION_SECRET en las variables de entorno");
  const exp = Date.now() + ADMIN_MAX_AGE * 1000;
  const payload = `admin.${exp}`;
  res.cookies.set(ADMIN_COOKIE, `${payload}.${sign(payload, secret)}`, {
    httpOnly: true,
    // strict: ningún sitio externo puede "arrastrar" la sesión de admin en un pedido.
    sameSite: "strict",
    secure: secure(),
    path: "/",
    maxAge: ADMIN_MAX_AGE,
  });
}

export function clearAdminCookie(res: NextResponse) {
  res.cookies.set(ADMIN_COOKIE, "", { httpOnly: true, sameSite: "strict", secure: secure(), path: "/", maxAge: 0 });
}

export function isAdmin(req: NextRequest): boolean {
  const secret = adminSecret();
  const v = req.cookies.get(ADMIN_COOKIE)?.value;
  if (!secret || !v) return false;
  const i = v.lastIndexOf(".");
  if (i <= 0) return false;
  const payload = v.slice(0, i);
  const sig = v.slice(i + 1);
  const expected = sign(payload, secret);
  if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return false;
  const exp = Number(payload.split(".")[1]);
  return Number.isFinite(exp) && exp > Date.now();
}

export function requireAdmin(req: NextRequest) {
  if (!isAdmin(req)) throw new HttpError(401, "Sesión de admin vencida. Ingresá el PIN de nuevo.");
}

/** Para el endpoint de cron externo: Authorization: Bearer <CRON_SECRET> o ?secret=. */
export function cronAuthorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? req.nextUrl.searchParams.get("secret") ?? "";
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(secret).digest();
  return timingSafeEqual(a, b);
}
