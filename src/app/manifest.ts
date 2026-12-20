import type { MetadataRoute } from "next";
import { cfg } from "@/lib/event";

// App instalable ("Agregar a inicio"). Nombre y descripción genéricos: no spoilean la sorpresa.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/hub",
    name: cfg.texts.appName,
    short_name: cfg.texts.appShortName,
    description: cfg.texts.surpriseDescription,
    lang: "es-AR",
    start_url: "/hub",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#f4eadb",
    theme_color: "#f4eadb",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
