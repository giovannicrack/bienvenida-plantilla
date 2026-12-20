import { connection, type NextRequest } from "next/server";
import { z } from "zod";
import { requireGuest } from "@/lib/auth";
import { bingoMark, bingoState } from "@/lib/bingo";
import { handle, ok, rateLimit, readBody } from "@/lib/http";

export const GET = handle(async (req: NextRequest) => {
  await connection();
  const guest = await requireGuest(req);
  return ok(await bingoState(guest.id));
});

export const POST = handle(async (req: NextRequest) => {
  const guest = await requireGuest(req);
  await rateLimit(`bingo:${guest.id}`, 10 * 60_000, 300);
  const body = await readBody(req, z.object({ index: z.number().int().min(0).max(99), on: z.boolean() }));
  const result = await bingoMark(guest.id, body.index, body.on);
  return ok({ result, state: await bingoState(guest.id) });
});
