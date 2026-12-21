"use client";
// Sprint 19: routes on an OpenStreetMap map (Leaflet), one colour per loop,
// the start marked. Loaded in the browser only.
import { useEffect, useRef } from "react";
import "leaflet/dist/leaflet.css";
import type { Pt } from "@/engine/routes/route.ts";

export type MapLine = { id: number | string; pts: Pt[]; color: string; label: string };

export function RouteMap({ lines, height = 360 }: { lines: MapLine[]; height?: number }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let map: import("leaflet").Map | null = null;
    let cancelled = false;
    (async () => {
      const L = await import("leaflet");
      if (cancelled || !el.current || !lines.length) return;
      map = L.map(el.current, { scrollWheelZoom: false, attributionControl: true });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map);
      const bounds = L.latLngBounds([]);
      for (const l of lines) {
        const ll = l.pts.map((p) => [p[1], p[0]] as [number, number]);
        L.polyline(ll, { color: l.color, weight: 4, opacity: 0.85 }).bindTooltip(l.label).addTo(map);
        ll.forEach((p) => bounds.extend(p));
      }
      const s = lines[0].pts[0];
      L.circleMarker([s[1], s[0]], { radius: 7, color: "#16211d", weight: 2, fillColor: "#ffffff", fillOpacity: 1 }).bindTooltip("Start").addTo(map);
      map.fitBounds(bounds, { padding: [20, 20] });
    })();
    return () => {
      cancelled = true;
      map?.remove();
    };
  }, [lines]);
  return <div ref={el} className="route-map" style={{ height }} role="img" aria-label={`Map of ${lines.map((l) => l.label).join(", ")}`} />;
}
