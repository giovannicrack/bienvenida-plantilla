import { connection, type NextRequest } from "next/server";
import { cronAuthorized } from "@/lib/auth";
import { refreshWithTimeout } from "@/lib/flight/refresh";
import { fail, handle, ok } from "@/lib/http";
import { kvSet } from "@/lib/db/kv";

/** Para un cron externo gratis (ej. cron-job.org cada 2 min): refresca aunque nadie esté mirando.
 *  Respeta el mismo guard (ventana, cupo, intervalo, lock): llamarlo de más NO gasta de más. */
async function run(req: NextRequest) {
  await connection();
  if (!cronAuthorized(req)) return fail(401, "No autorizado");
  // Registro del último llamado: el panel muestra si el cron está vivo.
  await kvSet("cron:last", new Date().toISOString()).catch(() => {});
  const result = await refreshWithTimeout("live", { source: "cron" });
  return ok({ ok: true, result });
}

export const GET = handle(run);
export const POST = handle(run);
