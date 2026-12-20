import { connection, type NextRequest } from "next/server";
import { requireViewer } from "@/lib/auth";
import { ranking } from "@/lib/activities";
import { handle, ok } from "@/lib/http";

export const GET = handle(async (req: NextRequest) => {
  await connection();
  const guest = await requireViewer(req);
  return ok({ ranking: await ranking(), me: guest?.id ?? null });
});
