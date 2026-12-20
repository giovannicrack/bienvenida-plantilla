import { connection, type NextRequest } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { adminOverview } from "@/lib/admin";
import { handle, ok } from "@/lib/http";
import { refreshWithTimeout } from "@/lib/flight/refresh";

export const GET = handle(async (req: NextRequest) => {
  await connection();
  requireAdmin(req);
  const channel = req.nextUrl.searchParams.get("channel") === "sim" ? "sim" : "live";
  // El panel también "despierta" el refresco (con el mismo guard y lock).
  await refreshWithTimeout(channel, { source: "admin" }).catch((e) => console.error("[refresh]", e));
  return ok(await adminOverview(channel));
});
