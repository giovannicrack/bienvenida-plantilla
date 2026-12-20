import { connection, type NextRequest } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { adminActivities } from "@/lib/admin";
import { handle, ok } from "@/lib/http";

export const GET = handle(async (req: NextRequest) => {
  await connection();
  requireAdmin(req);
  return ok(await adminActivities());
});
