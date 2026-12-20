import type { NextConfig } from "next";

const prod = process.env.NODE_ENV === "production";

// Content-Security-Policy: el navegador sólo carga código y datos de este mismo sitio
// (más los mosaicos del mapa). Si alguien lograra inyectar HTML, no puede traer scripts
// de afuera, ni mandar datos a otro servidor, ni meter la web en un iframe.
// 'unsafe-inline' en scripts lo necesita Next para hidratar sin nonces; en dev, además,
// 'unsafe-eval' y websockets para el recargado en caliente.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${prod ? "" : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://tile.openstreetmap.org",
  "font-src 'self' data:",
  `connect-src 'self'${prod ? "" : " ws: wss:"}`,
  "media-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  ...(prod ? ["upgrade-insecure-requests"] : []),
].join("; ");

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // La foto de la homenajeada no es un archivo público: hay que incluirla en la función que la sirve.
  outputFileTracingIncludes: { "/api/foto": ["./private/**/*"] },
  cacheComponents: true,
  partialPrefetching: true,
  // PGlite (Postgres embebido para local/tests) carga WASM: mejor que lo resuelva Node.
  serverExternalPackages: ["@electric-sql/pglite"],
  // Las páginas cargan sus datos en el navegador (polling): la validación de
  // "navegación instantánea" sólo para los segmentos que la pidan explícitamente.
  experimental: { instantInsights: { validationLevel: "manual-warning" } },
  turbopack: {
    root: process.cwd(),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self), payment=(), usb=(), interest-cohort=()" },
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          ...(prod ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }] : []),
        ],
      },
    ];
  },
};

export default nextConfig;
