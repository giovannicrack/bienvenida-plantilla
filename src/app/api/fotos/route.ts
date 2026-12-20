import { connection, type NextRequest } from "next/server";
import QRCode from "qrcode";
import { requireViewer } from "@/lib/auth";
import { cfg } from "@/lib/event";
import { handle, ok } from "@/lib/http";
import { getSettings } from "@/lib/db/kv";

export const GET = handle(async (req: NextRequest) => {
  await connection();
  await requireViewer(req);
  const settings = await getSettings();
  const url = settings.driveFolderUrl || cfg.driveFolderUrl || null;
  const qrSvg = url
    ? await QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#1C2742", light: "#00000000" } })
    : null;
  return ok({ url, qrSvg });
});
