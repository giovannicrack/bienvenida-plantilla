// Conexión a la base. Dos drivers, mismo SQL:
//  - Producción: Postgres de Supabase vía DATABASE_URL (pooler en modo transacción).
//  - Local y tests: PGlite (Postgres embebido en WebAssembly), sin instalar nada.

import { SCHEMA_SQL, SCHEMA_VERSION } from "./schema";

export interface Db {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
  exec(text: string): Promise<void>;
  kind: "postgres" | "pglite";
  close(): Promise<void>;
}

type GlobalWithDb = typeof globalThis & { __recibidaDb?: Promise<Db> };
const g = globalThis as GlobalWithDb;

export function getDb(): Promise<Db> {
  if (!g.__recibidaDb) {
    g.__recibidaDb = createDb().catch((err) => {
      g.__recibidaDb = undefined; // reintentar en el próximo request
      throw err;
    });
  }
  return g.__recibidaDb;
}

/** Sólo para tests: reemplaza la base global. */
export function setDbForTests(db: Promise<Db> | undefined) {
  g.__recibidaDb = db;
}

async function createDb(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (!url && process.env.VERCEL) {
    // En Vercel el disco no persiste: sin Postgres los datos se perderían en silencio.
    throw new Error("Falta DATABASE_URL en las variables de entorno de Vercel (ver README, sección 2).");
  }
  // Base local fuera del alcance del watcher de Next (si no, cada escritura recarga la página).
  const db = url ? await createPostgres(url) : await createPglite(process.env.PGLITE_DIR ?? "node_modules/.cache/recibida-pglite");
  await ensureSchema(db);
  return db;
}

export async function ensureSchema(db: Db) {
  try {
    const rows = await db.query<{ value: unknown }>("select value from recibida_kv where key = 'schema_version'");
    if (rows[0]?.value === SCHEMA_VERSION) return;
  } catch (err) {
    // Sólo si la tabla NO existe (42P01) se crea el esquema. Ante cualquier otro error
    // (red, timeout) NO se corre DDL: tomaría locks exclusivos y frenaría a todos.
    if ((err as { code?: string }).code !== "42P01") throw err;
  }
  await db.exec(SCHEMA_SQL);
}

async function createPostgres(url: string): Promise<Db> {
  // node-postgres (pg): una consulta por conexión, sin pipelining. postgres.js
  // pipelinea consultas en la misma conexión y eso se cuelga a través del pooler
  // de Supabase (Supavisor) en modo transacción (lo verificamos en producción).
  const { Pool } = await import("pg");
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  const pool = new Pool({
    connectionString: url,
    // Pocas conexiones por instancia: el pooler de Supabase admite 200 clientes en
    // total y Vercel puede levantar varias instancias en un pico.
    max: 3,
    // Serverless: cerrar rápido las conexiones ociosas y reciclarlas, para no
    // reusar sockets muertos después de que la función estuvo suspendida.
    idleTimeoutMillis: 5_000,
    maxLifetimeSeconds: 120,
    connectionTimeoutMillis: 10_000,
    query_timeout: 15_000,
    ssl: local ? false : { rejectUnauthorized: false },
  });
  pool.on("error", (err) => console.error("[db] conexión ociosa con error", err.message));
  if (process.env.VERCEL) {
    // Vercel Fluid: mantiene viva la instancia hasta cerrar las conexiones ociosas
    // antes de suspenderla. Sin esto, las instancias suspendidas dejan sockets
    // abiertos y agotan las 200 conexiones del pooler de Supabase.
    const { attachDatabasePool } = await import("@vercel/functions");
    attachDatabasePool(pool);
  }
  return {
    kind: "postgres",
    async query<T>(text: string, params: unknown[] = []) {
      // Reintenta errores transitorios de conexión (pooler saturado, socket cortado).
      for (let attempt = 0; ; attempt++) {
        try {
          const res = await pool.query(text, params);
          return res.rows as T[];
        } catch (err) {
          if (attempt >= 2 || !isTransient(err)) throw err;
          await new Promise((r) => setTimeout(r, 200 * (attempt + 1) + Math.random() * 200));
        }
      }
    },
    async exec(text: string) {
      await pool.query(text);
    },
    async close() {
      await pool.end();
    },
  };
}

/** Errores de conexión que vale la pena reintentar (nunca errores de SQL). */
export function isTransient(err: unknown): boolean {
  const e = err as { code?: string; message?: string };
  const msg = e?.message ?? "";
  return (
    /EMAXCONN|max client connections|ECONNRESET|ECONNREFUSED|ETIMEDOUT|Connection terminated|timeout exceeded when trying to connect|Client has encountered a connection error/i.test(msg) ||
    e?.code === "ECONNRESET" ||
    e?.code === "57P01" // admin_shutdown (conexión terminada por el servidor)
  );
}

export async function createPglite(dir: string): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  if (dir !== "memory://") {
    const fs = await import("node:fs");
    fs.mkdirSync(dir, { recursive: true });
  }
  const pg = new PGlite(dir);
  await pg.waitReady;
  return {
    kind: "pglite",
    async query<T>(text: string, params: unknown[] = []) {
      const res = await pg.query<T>(text, params);
      return res.rows;
    },
    async exec(text: string) {
      await pg.exec(text);
    },
    async close() {
      await pg.close();
    },
  };
}
