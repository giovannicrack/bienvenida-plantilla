import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { providerTest } from "@/lib/admin";
import { handle, ok, readBody } from "@/lib/http";

/** Una consulta real a un vuelo cualquiera (para el checklist pre-evento). Tope diario bajo. */
export const POST = handle(async (req: NextRequest) => {
  requireAdmin(req);
  const body = await readBody(
    req,
    z.object({
      ident: z.string().trim().min(3).max(10).regex(/^[A-Za-z0-9]+$/),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      provider: z.enum(["aeroapi", "airlabs"]),
    }),
  );
  return ok(await providerTest(body.ident.toUpperCase(), body.date, body.provider));
});
