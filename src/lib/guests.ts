// Registro y "login" de invitados (nombre + contacto opcional, sin contraseña).

import { getDb } from "./db";
import { randomUUID } from "node:crypto";
import { stableGuestToken, hashToken, GUEST_COLS, type Guest, type GuestStatus } from "./auth";
import { getSettings } from "./db/kv";
import { HttpError } from "./http";

const COLS = GUEST_COLS;
/** Tope de pedidos sin revisar: frena a alguien que intente llenar la lista de basura. */
const MAX_PENDING = 80;

/** Email en minúsculas o teléfono sólo con dígitos. */
export function normalizeContact(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = raw.trim();
  if (!s) return null;
  if (s.includes("@")) return s.toLowerCase();
  const digits = s.replace(/\D/g, "");
  return digits.length >= 6 ? digits : null;
}

export function displayName(first: string, last: string | null) {
  return last ? `${first} ${last}` : first;
}

/** Invitados con ese celular (o mail). Para teléfonos compara los últimos 7 dígitos
 *  (el número de abonado): así "+54 9 341 555-1234" y "341 15 555-1234" coinciden.
 *  Primero los que coinciden exacto. */
export async function findByContact(contact: string): Promise<Guest[]> {
  const db = await getDb();
  const isPhone = !contact.includes("@");
  return db.query<Guest>(
    `select ${COLS} from recibida_guests
     where contact is not null
       and (case when $2 then contact not like '%@%' and right(contact, 7) = right($1, 7) else contact = $1 end)
     order by (contact = $1) desc, created_at asc`,
    [contact, isPhone],
  );
}

async function issueToken(guestId: string): Promise<string> {
  const token = stableGuestToken(guestId);
  const db = await getDb();
  await db.query("update recibida_guests set token_hash = $2, updated_at = now() where id = $1", [guestId, hashToken(token)]);
  return token;
}

/** El celular ya está registrado: hay que entrar por "Ya me registré" (no se crea otro pedido). */
export const ALREADY_REGISTERED = "¡Che, ya estás registrado/a! Entrá con tu celu 👇";

/** Registro nuevo. Si ese celular ya está anotado NO crea un duplicado: tira 409 para que
 *  la pantalla lo mande a "Ya me registré" (así el admin no recibe pedidos repetidos). */
export async function registerOrLogin(input: {
  firstName: string;
  lastName: string | null;
  contact: string | null;
  rsvp: Guest["rsvp"];
}): Promise<{ guest: Guest; token: string }> {
  const contact = normalizeContact(input.contact);
  const db = await getDb();
  if (contact && (await findByContact(contact)).length > 0) {
    throw new HttpError(409, ALREADY_REGISTERED, { registered: true });
  }
  const { requireApproval } = await getSettings();
  if (requireApproval) {
    const pending = (await db.query<{ n: number }>("select count(*)::int as n from recibida_guests where status = 'pending'"))[0].n;
    if (pending >= MAX_PENDING) throw new HttpError(429, "Hay muchos pedidos esperando aprobación. Avisale a quien te mandó el link.");
  }
  const id = randomUUID();
  const token = stableGuestToken(id);
  const status: GuestStatus = requireApproval ? "pending" : "approved";
  const rows = await db.query<Guest>(
    `insert into recibida_guests (id, first_name, last_name, display_name, contact, rsvp, token_hash, status, reviewed_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning ${COLS}`,
    [id, input.firstName, input.lastName, displayName(input.firstName, input.lastName), contact, input.rsvp, hashToken(token), status, requireApproval ? null : new Date().toISOString()],
  );
  return { guest: rows[0], token };
}

/** "Ya me registré": alcanza con el celular. Si dos personas comparten los últimos dígitos
 *  (raro), pide también el nombre para desempatar. */
export async function loginByContact(rawContact: string, firstName?: string | null) {
  const contact = normalizeContact(rawContact);
  if (!contact) return null;
  let found = await findByContact(contact);
  if (found.length > 1) {
    const exact = found.filter((g) => g.contact === contact);
    if (exact.length === 1) found = exact;
  }
  if (found.length > 1) {
    const name = firstName?.trim().toLowerCase();
    const byName = name ? found.filter((g) => g.first_name.toLowerCase() === name) : [];
    if (byName.length !== 1) throw new HttpError(409, "Hay más de una persona con ese número. Poné también tu nombre.", { needName: true });
    found = byName;
  }
  const guest = found[0];
  if (!guest) return null;
  return { guest, token: await issueToken(guest.id) };
}

export async function setRsvp(guestId: string, rsvp: Guest["rsvp"]) {
  const db = await getDb();
  const rows = await db.query<Guest>(`update recibida_guests set rsvp = $2, updated_at = now() where id = $1 returning ${COLS}`, [guestId, rsvp]);
  return rows[0];
}

export async function listGuests() {
  const db = await getDb();
  return db.query<Guest & { last_seen_at: string | null; reviewed_at: string | null }>(
    `select ${COLS}, last_seen_at, reviewed_at from recibida_guests
     order by (status = 'pending') desc, created_at desc`,
  );
}

/** Admin: aprobar, rechazar (o volver a dejar en espera) a un invitado. */
export async function setGuestStatus(id: string, status: GuestStatus) {
  const db = await getDb();
  const rows = await db.query<Guest>(
    `update recibida_guests set status = $2, reviewed_at = now(), updated_at = now() where id = $1 returning ${COLS}`,
    [id, status],
  );
  if (!rows[0]) throw new HttpError(404, "Ese invitado ya no existe");
  return rows[0];
}

export async function approveAllPending(): Promise<number> {
  const db = await getDb();
  const rows = await db.query<{ id: string }>(
    "update recibida_guests set status = 'approved', reviewed_at = now(), updated_at = now() where status = 'pending' returning id",
  );
  return rows.length;
}

export async function deleteGuest(id: string) {
  const db = await getDb();
  await db.query("delete from recibida_guests where id = $1", [id]);
}
