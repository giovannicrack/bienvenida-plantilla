import { NextResponse, type NextRequest } from "next/server";
import { paraEllaKeyOk, requireViewer } from "@/lib/auth";
import { handle } from "@/lib/http";
import { hasHonoreePhoto, PHOTO_PLACEHOLDER, readHonoreePhoto } from "@/lib/photo";

/** Foto de la homenajeada (invitación): sólo invitados aprobados, admin o el link "para ella". */
export const GET = handle(async (req: NextRequest) => {
  if (!paraEllaKeyOk(req.nextUrl.searchParams.get("k"))) await requireViewer(req);
  if (!hasHonoreePhoto()) {
    const res = NextResponse.redirect(new URL(PHOTO_PLACEHOLDER, req.url));
    res.headers.set("cache-control", "no-store");
    return res;
  }
  const buf = await readHonoreePhoto();
  return new Response(new Uint8Array(buf), {
    headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=3600" },
  });
});
