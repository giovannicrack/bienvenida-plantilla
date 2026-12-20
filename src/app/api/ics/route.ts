import { type NextRequest } from "next/server";
import { requireViewer } from "@/lib/auth";
import { cfg, fill, baseVars } from "@/lib/event";
import { eventTimes, buildIcs } from "@/lib/calendar";
import { handle } from "@/lib/http";
import { calendarDescription } from "@/lib/public-config";

/** Archivo .ics para "Guardar fecha" (tiene la dirección: sólo invitados aprobados). */
export const GET = handle(async (req: NextRequest) => {
  await requireViewer(req);
  const { start, end } = eventTimes();
  const ics = buildIcs({
    title: fill(cfg.texts.siteTitle, baseVars()),
    description: calendarDescription(),
    location: `${cfg.event.venueName}, ${cfg.event.address}`,
    start,
    end,
  });
  return new Response(ics, {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": 'attachment; filename="bienvenida.ics"',
      "cache-control": "private, no-store",
    },
  });
});
