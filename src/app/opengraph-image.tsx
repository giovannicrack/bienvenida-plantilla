import { ImageResponse } from "next/og";
import { cfg, baseVars, fill } from "@/lib/event";

// Preview del link (WhatsApp, etc.). En modo sorpresa no lleva el nombre.
export const alt = "Tenés una invitación";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  const title = cfg.surpriseMode ? "Tenés una invitación" : fill(cfg.texts.siteTitle, baseVars());
  const stripes = "repeating-linear-gradient(-45deg, #d2452f 0 28px, #fffaf1 28px 56px, #6cace4 56px 84px, #fffaf1 84px 112px)";
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: stripes, padding: 28 }}>
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            background: "#f4eadb",
            padding: "56px 64px",
            color: "#1c2742",
          }}
        >
          <div style={{ display: "flex", fontSize: 26, letterSpacing: 8, textTransform: "uppercase", color: "#4b5571" }}>
            Correo de abrazos · por avión
          </div>
          <div style={{ display: "flex", fontSize: 92, fontWeight: 800, lineHeight: 1.02, maxWidth: 820 }}>{title} ✉️</div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
            <div style={{ display: "flex", fontSize: 32, color: "#4b5571" }}>Abrí el sobre para ver de qué se trata</div>
            <div
              style={{
                display: "flex",
                width: 150,
                height: 150,
                borderRadius: 999,
                border: "6px solid #d2452f",
                color: "#d2452f",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 26,
                fontWeight: 800,
                transform: "rotate(-14deg)",
              }}
            >
              CABA
            </div>
          </div>
        </div>
      </div>
    ),
    size,
  );
}
