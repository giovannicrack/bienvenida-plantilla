import { describe, expect, it, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { getDb } from "@/lib/db";
import { getControl, kvGet, patchControl } from "@/lib/db/kv";
import { freshDb } from "./helpers";

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : /\.(ts|tsx)$/.test(e.name) ? [path.join(dir, e.name)] : [],
  );
}

describe("parámetros JSON en SQL", () => {
  it("nunca se castea un parámetro directo a jsonb ($n::jsonb): postgres.js lo doble-codifica", () => {
    const offenders = walk(path.join(__dirname, "..", "src")).filter((f) => /\$\d+::jsonb/.test(fs.readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });

  describe("kv tolera valores doble-codificados (datos viejos)", () => {
    beforeEach(async () => {
      await freshDb();
    });
    it("lee y repara un objeto guardado como texto JSON", async () => {
      const db = await getDb();
      const bad = JSON.stringify(JSON.stringify({ running: true, speed: 60, simAnchorMs: 1, realAnchorMs: 2, scenario: "directo" }));
      await db.query("insert into recibida_kv (key, value) values ('sim:clock', $1::text::jsonb)", [bad]);
      expect(await kvGet<{ speed: number }>("sim:clock")).toMatchObject({ speed: 60, running: true });
      await db.query("insert into recibida_kv (key, value) values ('tracker:live', $1::text::jsonb)", [JSON.stringify(["{\"x\":1}"])]);
      await patchControl("live", { apiPaused: true });
      const c = await getControl("live");
      expect(c.apiPaused).toBe(true);
      expect(c.history).toEqual([]);
      const raw = await db.query<{ t: string }>("select jsonb_typeof(value) as t from recibida_kv where key = 'tracker:live'");
      expect(raw[0].t).toBe("object");
    });
  });
});

describe("reintentos de conexión", () => {
  it("sólo reintenta errores transitorios de conexión, nunca errores de SQL", async () => {
    const { isTransient } = await import("@/lib/db");
    expect(isTransient(new Error("(EMAXCONN) max client connections reached, limit: 200"))).toBe(true);
    expect(isTransient(new Error("Connection terminated unexpectedly"))).toBe(true);
    expect(isTransient(Object.assign(new Error("x"), { code: "ECONNRESET" }))).toBe(true);
    expect(isTransient(Object.assign(new Error('relation "x" does not exist'), { code: "42P01" }))).toBe(false);
    expect(isTransient(new Error("canceling statement due to statement timeout"))).toBe(false);
  });
});
