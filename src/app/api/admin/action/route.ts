import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { actionSchema, runAction } from "@/lib/admin";
import { handle, ok, readBody } from "@/lib/http";

export const POST = handle(async (req: NextRequest) => {
  requireAdmin(req);
  const body = await readBody(req, z.object({ channel: z.enum(["live", "sim"]), payload: actionSchema }));
  const result = await runAction(body.channel, body.payload);
  return ok({ ok: true, ...(result ?? {}) });
});
