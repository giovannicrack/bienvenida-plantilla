import { describe, expect, it, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { SCHEMA_SQL } from "@/lib/db/schema";
import { ensureSchema, type Db } from "@/lib/db";
import { freshDb } from "./helpers";

describe("esquema SQL", () => {
  let db: Db;
  beforeEach(async () => {
    db = await freshDb();
  });

  it("supabase/schema.sql está sincronizado con src/lib/db/schema.ts", () => {
    const file = fs.readFileSync(path.join(__dirname, "..", "supabase", "schema.sql"), "utf8");
    expect(file).toBe(SCHEMA_SQL);
  });

  it("es idempotente (se puede aplicar dos veces)", async () => {
    await db.exec(SCHEMA_SQL);
    await ensureSchema(db);
    const rows = await db.query<{ n: number }>("select count(*)::int as n from recibida_kv where key='schema_version'");
    expect(rows[0].n).toBe(1);
  });

  it("try_lock: sólo uno lo obtiene hasta que expira o se libera", async () => {
    const a = await db.query<{ ok: boolean }>("select recibida_try_lock('x','a',30000) as ok");
    const b = await db.query<{ ok: boolean }>("select recibida_try_lock('x','b',30000) as ok");
    expect(a[0].ok).toBe(true);
    expect(b[0].ok).toBe(false);
    await db.query("select recibida_release_lock('x','b')"); // otro holder no lo libera
    expect((await db.query<{ ok: boolean }>("select recibida_try_lock('x','c',30000) as ok"))[0].ok).toBe(false);
    await db.query("select recibida_release_lock('x','a')");
    expect((await db.query<{ ok: boolean }>("select recibida_try_lock('x','c',30000) as ok"))[0].ok).toBe(true);
  });

  it("try_lock: un lock vencido se puede tomar", async () => {
    await db.query("select recibida_try_lock('y','a',1)");
    await new Promise((r) => setTimeout(r, 20));
    expect((await db.query<{ ok: boolean }>("select recibida_try_lock('y','b',30000) as ok"))[0].ok).toBe(true);
  });

  it("reserve_quota respeta el tope diario y mensual", async () => {
    const q = (n: number) =>
      db.query<{ r: { ok: boolean; day: number; month: number } }>(
        "select recibida_reserve_quota('2027-03-11','2027-03',$1,3,4) as r",
        [n],
      );
    expect((await q(2))[0].r).toEqual({ ok: true, day: 2, month: 2 });
    expect((await q(2))[0].r.ok).toBe(false); // 4 > 3 diario
    expect((await q(1))[0].r).toEqual({ ok: true, day: 3, month: 3 });
    // otro día, pero el mensual (4) limita
    const other = await db.query<{ r: { ok: boolean } }>("select recibida_reserve_quota('2027-03-12','2027-03',2,3,4) as r");
    expect(other[0].r.ok).toBe(false);
  });

  it("rate_hit corta después del máximo", async () => {
    const hit = async () => (await db.query<{ ok: boolean }>("select recibida_rate_hit('k', 60000, 2) as ok"))[0].ok;
    expect(await hit()).toBe(true);
    expect(await hit()).toBe(true);
    expect(await hit()).toBe(false);
  });
});
