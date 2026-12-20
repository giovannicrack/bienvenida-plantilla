import { connection, type NextRequest } from "next/server";
import { z } from "zod";
import { requireGuest } from "@/lib/auth";
import { quizAnswer, quizBeginQuestion, quizStart, quizState } from "@/lib/activities";
import { cfg } from "@/lib/event";
import { handle, HttpError, ok, rateLimit, readBody } from "@/lib/http";

function requireQuizEnabled() {
  if (!cfg.quiz.enabled) throw new HttpError(404, "El quiz no está disponible.");
}

export const GET = handle(async (req: NextRequest) => {
  await connection();
  requireQuizEnabled();
  const guest = await requireGuest(req);
  return ok(await quizState(guest.id));
});

export const POST = handle(async (req: NextRequest) => {
  requireQuizEnabled();
  const guest = await requireGuest(req);
  await rateLimit(`quiz:${guest.id}`, 10 * 60_000, 200);
  const body = await readBody(
    req,
    z.discriminatedUnion("op", [
      z.object({ op: z.literal("start") }),
      z.object({ op: z.literal("begin") }),
      z.object({ op: z.literal("answer"), index: z.number().int().min(0).max(100), option: z.number().int().min(0).max(3).nullable() }),
    ]),
  );
  if (body.op === "start") {
    await quizStart(guest.id);
    await quizBeginQuestion(guest.id);
    return ok(await quizState(guest.id));
  }
  if (body.op === "begin") {
    await quizBeginQuestion(guest.id);
    return ok(await quizState(guest.id));
  }
  const result = await quizAnswer(guest.id, body.index, body.option);
  return ok({ result, state: await quizState(guest.id) });
});
