// Genera los íconos PNG de la app instalable (public/) a partir del sobre de src/app/icon.svg.
// Uso: npx tsx scripts/export-icons.ts
import sharp from "sharp";
import { writeFileSync } from "node:fs";

const PAPER = "#f4eadb";
const INK = "#1c2742";
const SELLO = "#d2452f";

/** Sobre + sello. `pad` = margen (0..1) para íconos "maskable" que el sistema recorta en círculo. */
function svg(pad: number, rounded: boolean) {
  const s = 64;
  const k = 1 - pad * 2;
  const o = (s * pad);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s} ${s}">
  <rect width="${s}" height="${s}" ${rounded ? 'rx="14"' : ""} fill="${PAPER}"/>
  <g transform="translate(${o} ${o}) scale(${k})">
    <rect x="9" y="15" width="46" height="34" rx="4" fill="#fffaf1" stroke="${INK}" stroke-width="3"/>
    <path d="M9 19l23 16 23-16" fill="none" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>
    <circle cx="47" cy="45" r="11" fill="${SELLO}"/>
    <path d="M42 45.5l3.5 3.5 6-7" fill="none" stroke="#fffaf1" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
  </g>
</svg>`;
}

async function png(file: string, size: number, pad: number, rounded: boolean) {
  const buf = await sharp(Buffer.from(svg(pad, rounded)), { density: 1200 }).resize(size, size).png().toBuffer();
  writeFileSync(file, buf);
  console.log(`✔ ${file} (${size}×${size})`);
}

(async () => {
  await png("public/icon-192.png", 192, 0, true);
  await png("public/icon-512.png", 512, 0, true);
  await png("public/icon-maskable-512.png", 512, 0.12, false);
  await png("src/app/apple-icon.png", 180, 0.06, false); // iOS redondea solo: fondo lleno, sin transparencias
})();
