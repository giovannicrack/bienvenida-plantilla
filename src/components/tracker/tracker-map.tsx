"use client";

import { useEffect, useRef, useState } from "react";
import "leaflet/dist/leaflet.css";
import type { Map as LMap, Marker, Polyline, LatLngExpression } from "leaflet";
import type { PublicState } from "@/lib/types";
import { greatCirclePath, greatCirclePoint, haversineKm } from "@/lib/geo";
import { packagePosition, phaseOf } from "./use-tracker";

const PKG_SVG = `<svg viewBox="0 0 120 90" width="58" height="44" xmlns="http://www.w3.org/2000/svg"><g stroke="#1c2742" stroke-width="3.2" stroke-linejoin="round" stroke-linecap="round"><path d="M34 42 C 16 30, 6 28, 3 18 C 14 22, 22 20, 30 24 C 22 16, 20 10, 24 4 C 30 14, 36 22, 40 32 Z" fill="#fffaf1"/><path d="M86 42 C 104 30, 114 28, 117 18 C 106 22, 98 20, 90 24 C 98 16, 100 10, 96 4 C 90 14, 84 22, 80 32 Z" fill="#fffaf1"/><rect x="32" y="30" width="56" height="48" rx="5" fill="#c9a877"/><path d="M32 44 H88" stroke="#a8834f" stroke-width="2.4"/><rect x="54" y="30" width="12" height="48" fill="#f5b321" stroke-width="2.4"/><rect x="38" y="52" width="14" height="10" rx="1.5" fill="#fffaf1" stroke-width="2"/></g></svg>`;

function dot(label: string, color: string) {
  return `<div style="display:flex;align-items:center;gap:4px;transform:translate(-7px,-7px)"><span style="width:14px;height:14px;border-radius:99px;background:${color};border:2.5px solid #1c2742;display:block"></span><span style="font:700 11px var(--font-martian),monospace;letter-spacing:.08em;background:#fffaf1;border:1.5px solid #1c2742;border-radius:6px;padding:1px 5px;color:#1c2742;white-space:nowrap">${label}</span></div>`;
}

export function TrackerMap({ st, now }: { st: PublicState; now: number | null }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<LMap | null>(null);
  const L = useRef<typeof import("leaflet") | null>(null);
  const layers = useRef<{ pkg?: Marker; flown?: Polyline[]; static: (Marker | Polyline)[] }>({ static: [] });
  const shown = useRef<{ lat: number; lon: number } | null>(null);
  const lastPhase = useRef<string | null>(null);
  const stRef = useRef(st);
  const nowRef = useRef(now);
  const [ready, setReady] = useState(false);
  const [follow, setFollow] = useState(false);
  const followRef = useRef(follow);

  useEffect(() => {
    stRef.current = st;
    nowRef.current = now;
    followRef.current = follow;
  });

  // Inicializar Leaflet (sólo en el navegador).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const leaflet = await import("leaflet");
      if (cancelled || !el.current || map.current) return;
      L.current = leaflet;
      const m = leaflet.map(el.current, { zoomControl: false, attributionControl: true, worldCopyJump: false, scrollWheelZoom: false });
      leaflet
        .tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
          maxZoom: 18,
          className: "tiles-postal",
        })
        .addTo(m);
      leaflet.control.zoom({ position: "bottomright" }).addTo(m);
      map.current = m;
      setReady(true);
    })();
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
    };
  }, []);

  // Capas estáticas: rutas, aeropuertos, destino. Se rehacen cuando cambia la estructura.
  const structureKey = `${st.legs.map((l) => l.origin.iata + l.destination.iata).join("-")}|${phaseOf(st.state)}|${st.roadRoute.length}`;
  useEffect(() => {
    const m = map.current;
    const leaflet = L.current;
    if (!ready || !m || !leaflet) return;
    layers.current.static.forEach((l) => l.remove());
    layers.current.flown?.forEach((l) => l.remove());
    layers.current.static = [];
    const s = stRef.current;
    const phase = phaseOf(s.state);

    const add = <T extends Marker | Polyline>(l: T) => {
      l.addTo(m);
      layers.current.static.push(l);
      return l;
    };

    s.legs.forEach((leg) => {
      const path = greatCirclePath(leg.origin, leg.destination, 96).map((p) => [p.lat, p.lon] as LatLngExpression);
      add(leaflet.polyline(path, { color: "#1c2742", weight: 2.5, opacity: 0.55, dashArray: "2 8", lineCap: "round" }));
    });
    layers.current.flown = s.legs.map(() => leaflet.polyline([], { color: "#d2452f", weight: 4, opacity: 0.95, lineCap: "round" }).addTo(m));

    const airports = new Map<string, { lat: number; lon: number }>();
    s.legs.forEach((l) => {
      airports.set(l.origin.iata, l.origin);
      airports.set(l.destination.iata, l.destination);
    });
    airports.forEach((p, iata) =>
      add(leaflet.marker([p.lat, p.lon], { icon: leaflet.divIcon({ className: "marker-clean", html: dot(iata, "#6cace4"), iconSize: [0, 0] }), interactive: false })),
    );

    const road = [...s.roadRoute.map((r) => [r.lat, r.lon] as LatLngExpression), [s.venue.lat, s.venue.lon] as LatLngExpression];
    add(leaflet.polyline(road, { color: "#4f7d2c", weight: 3, opacity: phase === "road" || phase === "landed" || phase === "arrived" ? 0.85 : 0.35, dashArray: "1 7", lineCap: "round" }));
    add(
      leaflet.marker([s.venue.lat, s.venue.lon], {
        icon: leaflet.divIcon({ className: "marker-clean", html: `<div style="transform:translate(-16px,-34px);font-size:30px;filter:drop-shadow(0 2px 2px rgba(0,0,0,.3))">🏡</div>`, iconSize: [0, 0] }),
        interactive: false,
      }),
    );

    if (!layers.current.pkg) {
      layers.current.pkg = leaflet.marker([s.legs[0].origin.lat, s.legs[0].origin.lon], {
        icon: leaflet.divIcon({ className: "marker-clean", html: `<div style="transform:translate(-29px,-30px)" class="anim-float">${PKG_SVG}</div>`, iconSize: [0, 0] }),
        zIndexOffset: 1000,
        keyboard: false,
      });
    }
    layers.current.pkg.addTo(m);

    // Encuadre según la fase
    if (lastPhase.current !== phase) {
      lastPhase.current = phase;
      const pts: [number, number][] =
        phase === "road" || phase === "landed" || phase === "arrived"
          ? [...s.roadRoute.map((r) => [r.lat, r.lon] as [number, number]), [s.venue.lat, s.venue.lon]]
          : s.legs.flatMap((l) => [[l.origin.lat, l.origin.lon] as [number, number], [l.destination.lat, l.destination.lon] as [number, number]]);
      m.fitBounds(leaflet.latLngBounds(pts), { padding: [28, 28], maxZoom: 9 });
    }
  }, [ready, structureKey]);

  // Animación: el paquete se mueve suave hacia la posición estimada.
  useEffect(() => {
    if (!ready) return;
    let raf = 0;
    let lastFrame = 0;
    const frame = (t: number) => {
      raf = requestAnimationFrame(frame);
      if (t - lastFrame < 66) return; // ~15 fps alcanza
      lastFrame = t;
      const s = stRef.current;
      const n = nowRef.current ?? Date.parse(s.now);
      const target = packagePosition(s, n);
      const cur = shown.current;
      let next = target;
      if (cur && haversineKm(cur, target) < 800) {
        next = { ...target, lat: cur.lat + (target.lat - cur.lat) * 0.12, lon: cur.lon + (target.lon - cur.lon) * 0.12 };
      }
      shown.current = { lat: next.lat, lon: next.lon };
      layers.current.pkg?.setLatLng([next.lat, next.lon]);

      // tramo recorrido
      if (target.phase === "air") {
        const leg = s.legs[s.activeLeg];
        const pts: LatLngExpression[] = [];
        for (let i = 0; i < 48; i++) {
          const p = greatCirclePoint(leg.origin, leg.destination, (target.progress * i) / 48);
          pts.push([p.lat, p.lon]);
        }
        pts.push([next.lat, next.lon]); // termina justo donde se dibuja el paquete
        layers.current.flown?.[s.activeLeg]?.setLatLngs(pts);
      }
      s.legs.forEach((leg, i) => {
        if (leg.landed) layers.current.flown?.[i]?.setLatLngs(greatCirclePath(leg.origin, leg.destination, 48).map((p) => [p.lat, p.lon]));
      });
      if (followRef.current) map.current?.panTo([next.lat, next.lon], { animate: false });
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [ready]);

  return (
    <div className="relative overflow-hidden rounded-[16px] border-2 border-ink">
      <div ref={el} className="h-[310px] w-full" role="img" aria-label="Mapa con el recorrido del paquete" />
      <button
        type="button"
        onClick={() => setFollow((f) => !f)}
        aria-pressed={follow}
        className={`absolute top-2 left-2 z-[500] rounded-full border-2 border-ink px-3 py-1.5 text-[0.8rem] font-bold shadow-[2px_2px_0_var(--ink)] ${
          follow ? "bg-sol" : "bg-card"
        }`}
      >
        {follow ? "Siguiendo 📦" : "Seguir al paquete"}
      </button>
    </div>
  );
}
