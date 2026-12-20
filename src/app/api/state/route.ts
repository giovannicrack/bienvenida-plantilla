import { after, connection, type NextRequest } from "next/server";
import { isAdmin, requireViewer } from "@/lib/auth";
import { fail, handle, ok } from "@/lib/http";
import { refreshWithTimeout } from "@/lib/flight/refresh";
import { buildPublicState } from "@/lib/tracker/state";

// Estado del tracker. Barato: sólo lee el cache. Si el dato está viejo, "despierta"
// un refresco en segundo plano (con lock: a lo sumo uno por intervalo).
export const GET = handle(async (req: NextRequest) => {
  await connection();
  const sim = req.nextUrl.searchParams.get("channel") === "sim";
  if (sim) {
    if (!isAdmin(req)) return fail(401, "Sólo admin");
    await refreshWithTimeout("sim", { source: "admin" }).catch((e) => console.error("[refresh sim]", e));
    return ok(await buildPublicState("sim"));
  }
  // Posición del vuelo y del auto: sólo invitados aprobados (o admin). Por eso la
  // respuesta NO se cachea en el CDN (si no, se la serviría a cualquiera).
  await requireViewer(req);
  const state = await buildPublicState("live");
  after(() => refreshWithTimeout("live", { source: "guest" }).catch((e) => console.error("[refresh]", e)));
  return ok(state, { headers: { "cache-control": "private, no-store" } });
});
