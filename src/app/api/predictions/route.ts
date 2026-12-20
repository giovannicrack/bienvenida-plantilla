import { connection, type NextRequest } from "next/server";
import { z } from "zod";
import { requireGuest, requireViewer } from "@/lib/auth";
import { listPredictions, votePrediction } from "@/lib/activities";
import { cleanText, handle, ok, rateLimit, readBody } from "@/lib/http";

export const GET = handle(async (req: NextRequest) => {
  await connection();
  const guest = await requireViewer(req);
  return ok({ items: await listPredictions(guest?.id ?? null), me: guest?.id ?? null });
});

export const POST = handle(async (req: NextRequest) => {
  const guest = await requireGuest(req);
  await rateLimit(`vote:${guest.id}`, 10 * 60_000, 80);
  const body = await readBody(
    req,
    z.object({ itemId: z.string().min(1).max(40), optionId: z.string().min(1).max(40), comment: z.string().max(200).nullable().optional() }),
  );
  const comment = body.comment ? cleanText(body.comment, 80, true) || null : null;
  await votePrediction(guest.id, body.itemId, body.optionId, comment);
  return ok({ items: await listPredictions(guest.id), me: guest.id });
});
