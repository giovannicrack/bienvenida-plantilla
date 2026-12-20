import { connection } from "next/server";
import { getDb } from "@/lib/db";
import { getFlightCache, getControl } from "@/lib/db/kv";
import { cfg } from "@/lib/event";

/** Salud mínima y pública (sin secretos). También mantiene "despierta" la base. */
export async function GET() {
  await connection();
  const started = Date.now();
  try {
    const db = await getDb();
    await db.query("select 1");
    const [cache, control] = await Promise.all([getFlightCache("live", cfg.legs.length), getControl("live")]);
    return Response.json(
      {
        ok: true,
        db: db.kind,
        dbMs: Date.now() - started,
        now: new Date().toISOString(),
        tracker: {
          lastFetch: cache.fetchedAt,
          lastError: cache.lastError?.at ?? null,
          failures: cache.consecutiveFailures,
          apiPaused: control.apiPaused,
          manual: Boolean(control.override),
        },
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (err) {
    console.error("[health]", err);
    return Response.json({ ok: false, error: "db" }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
