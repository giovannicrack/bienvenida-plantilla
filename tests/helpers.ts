import { createPglite, ensureSchema, setDbForTests, type Db } from "@/lib/db";

/** Base nueva en memoria (PGlite) con el esquema real aplicado. */
export async function freshDb(): Promise<Db> {
  const db = await createPglite("memory://");
  await ensureSchema(db);
  setDbForTests(Promise.resolve(db));
  return db;
}

export const iso = (ms: number) => new Date(ms).toISOString();
export const MIN = 60_000;
export const HOUR = 60 * MIN;
