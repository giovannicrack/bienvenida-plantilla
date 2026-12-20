import type { Metadata, Viewport } from "next";
import { Instrument_Sans, Martian_Mono, Shrikhand } from "next/font/google";
import "./globals.css";
import { cfg, baseVars, fill } from "@/lib/event";
import { publicConfig } from "@/lib/public-config";
import { ConfigProvider } from "@/components/config-context";

const display = Shrikhand({ weight: "400", subsets: ["latin"], variable: "--font-shrikhand", display: "swap" });
const sans = Instrument_Sans({ subsets: ["latin"], variable: "--font-instrument", display: "swap" });
const mono = Martian_Mono({ subsets: ["latin"], variable: "--font-martian", display: "swap" });

const title = cfg.surpriseMode ? cfg.texts.surpriseTitle : fill(cfg.texts.siteTitle, baseVars());
const description = cfg.surpriseMode ? cfg.texts.surpriseDescription : fill(cfg.texts.inviteSubline, baseVars());

const siteUrl =
  process.env.SITE_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000");

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title,
  description,
  // Nunca indexar (sorpresa + privacidad). También hay robots.txt y X-Robots-Tag.
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  openGraph: { title, description, type: "website", locale: "es_AR" },
  twitter: { card: "summary_large_image", title, description },
  appleWebApp: { capable: true, title: cfg.texts.appShortName, statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: "#f4eadb",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es-AR" className={`${display.variable} ${sans.variable} ${mono.variable} antialiased`}>
      <body>
        <ConfigProvider value={publicConfig()}>{children}</ConfigProvider>
      </body>
    </html>
  );
}
