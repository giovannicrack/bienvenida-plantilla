// Piezas gráficas del universo "correo aéreo".

import type { CSSProperties } from "react";

export function Postmark({
  top = "CABA · ARGENTINA",
  bottom = "11 · MAR · 2027",
  center = "BIENVENIDA",
  size = 132,
  className = "",
  color = "var(--sello)",
  style,
}: {
  top?: string;
  bottom?: string;
  center?: string;
  size?: number;
  className?: string;
  color?: string;
  style?: CSSProperties;
}) {
  const id = `pm-${top.length}-${bottom.length}-${center.length}`;
  // El texto del medio tiene que entrar en el círculo chico: las palabras largas
  // ("BIENVENIDA", "EN ADUANA") van con letra un poco más chica.
  const centerSize = center.length > 8 ? Math.max(7, (10 * 8.5) / center.length) : 10;
  const centerSpacing = center.length > 8 ? 0.6 : 1;
  return (
    <svg
      viewBox="0 0 220 120"
      width={size * 1.8}
      height={size}
      className={className}
      style={{ mixBlendMode: "multiply", ...style }}
      aria-hidden="true"
    >
      <defs>
        <filter id={`${id}-rubber`}>
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="4" />
          <feDisplacementMap in="SourceGraphic" scale="2.2" />
          <feComponentTransfer>
            <feFuncA type="discrete" tableValues="0 1 1 1 0.85 1" />
          </feComponentTransfer>
        </filter>
        <path id={`${id}-top`} d="M 18 60 A 42 42 0 0 1 102 60" />
        <path id={`${id}-bot`} d="M 14 60 A 46 46 0 0 0 106 60" />
      </defs>
      <g filter={`url(#${id}-rubber)`} fill="none" stroke={color} opacity="0.92">
        <circle cx="60" cy="60" r="54" strokeWidth="3.2" />
        <circle cx="60" cy="60" r="34" strokeWidth="1.6" />
        {[0, 1, 2, 3].map((i) => (
          <path
            key={i}
            d={`M 112 ${30 + i * 20} q 13 -9 26 0 t 26 0 t 26 0 t 26 0`}
            strokeWidth="3"
            strokeLinecap="round"
          />
        ))}
        <text fill={color} stroke="none" fontFamily="var(--font-martian), monospace" fontSize="10.5" letterSpacing="2.2" fontWeight="700">
          <textPath href={`#${id}-top`} startOffset="50%" textAnchor="middle">
            {top}
          </textPath>
        </text>
        <text fill={color} stroke="none" fontFamily="var(--font-martian), monospace" fontSize="10.5" letterSpacing="2.2" fontWeight="700">
          <textPath href={`#${id}-bot`} startOffset="50%" textAnchor="middle" dominantBaseline="hanging">
            {bottom}
          </textPath>
        </text>
        <text x="60" y="64" textAnchor="middle" fill={color} stroke="none" fontFamily="var(--font-martian), monospace" fontSize={centerSize} fontWeight="800" letterSpacing={centerSpacing}>
          {center}
        </text>
      </g>
    </svg>
  );
}

/** Código de barras decorativo derivado del texto. */
export function Barcode({ value, height = 44, className = "" }: { value: string; height?: number; className?: string }) {
  const bars: number[] = [];
  for (const ch of value) {
    const c = ch.charCodeAt(0);
    bars.push((c % 3) + 1, ((c >> 2) % 2) + 1, ((c >> 3) % 3) + 1);
  }
  let x = 0;
  const rects = bars.map((w, i) => {
    const r = i % 2 === 0 ? <rect key={i} x={x} y={0} width={w} height={height} /> : null;
    x += w + (i % 2 === 0 ? 0 : 0.6);
    return r;
  });
  return (
    <svg viewBox={`0 0 ${x} ${height}`} preserveAspectRatio="none" className={className} style={{ height }} aria-hidden="true">
      <g fill="var(--ink)">{rects}</g>
    </svg>
  );
}

/** El "paquete con alitas" (marcador del mapa y mascota). */
export function WingedPackage({ size = 56, className = "", flap = true }: { size?: number; className?: string; flap?: boolean }) {
  return (
    <svg viewBox="0 0 120 90" width={size} height={size * 0.75} className={className} aria-hidden="true">
      <g stroke="var(--ink)" strokeWidth="3.2" strokeLinejoin="round" strokeLinecap="round">
        <g style={flap ? { transformOrigin: "34px 40px", animation: "wiggle 0.5s ease-in-out infinite" } : undefined}>
          <path d="M34 42 C 16 30, 6 28, 3 18 C 14 22, 22 20, 30 24 C 22 16, 20 10, 24 4 C 30 14, 36 22, 40 32 Z" fill="#fffaf1" />
        </g>
        <g style={flap ? { transformOrigin: "86px 40px", animation: "wiggle 0.5s ease-in-out infinite reverse" } : undefined}>
          <path d="M86 42 C 104 30, 114 28, 117 18 C 106 22, 98 20, 90 24 C 98 16, 100 10, 96 4 C 90 14, 84 22, 80 32 Z" fill="#fffaf1" />
        </g>
        <rect x="32" y="30" width="56" height="48" rx="5" fill="var(--kraft)" />
        <path d="M32 44 H88" stroke="var(--kraft-deep)" strokeWidth="2.4" />
        <rect x="54" y="30" width="12" height="48" fill="var(--sol)" strokeWidth="2.4" />
        <rect x="38" y="52" width="14" height="10" rx="1.5" fill="#fffaf1" strokeWidth="2" />
        <path d="M71 56 h11 M71 62 h8" strokeWidth="2.2" />
      </g>
    </svg>
  );
}

export function AirmailBand({ className = "" }: { className?: string }) {
  return <div className={`airmail-band h-2.5 w-full ${className}`} aria-hidden="true" />;
}

/** Título de sección con etiqueta mono arriba. */
export function SectionTitle({ kicker, title, className = "" }: { kicker: string; title: string; className?: string }) {
  return (
    <header className={className}>
      <p className="label-mono text-ink-soft">{kicker}</p>
      <h1 className="font-display text-[2.1rem] leading-[1.05] text-ink mt-1">{title}</h1>
    </header>
  );
}

export function Spinner({ label = "Cargando" }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-16 text-ink-soft" role="status">
      <WingedPackage size={64} className="anim-float" />
      <span className="label-mono">{label}…</span>
    </div>
  );
}
