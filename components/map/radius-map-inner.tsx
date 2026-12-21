"use client";
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect } from "react";
import { Circle, CircleMarker, MapContainer, TileLayer, Tooltip, useMap, useMapEvents } from "react-leaflet";
import type { GridCell, LatLng } from "@/lib/types";

export interface MapPoint extends LatLng {
  id: string;
  label: string;
  hasEmail: boolean;
}

export interface RadiusMapProps {
  center: LatLng;
  radiusKm: number;
  cells?: GridCell[];
  points?: MapPoint[];
  onCenterChange?: (c: LatLng) => void;
  className?: string;
}

function FitToCircle({ center, radiusKm }: { center: LatLng; radiusKm: number }) {
  const map = useMap();
  useEffect(() => {
    const bounds = L.latLng(center.lat, center.lng).toBounds(radiusKm * 2000 * 1.08);
    map.fitBounds(bounds, { animate: true, padding: [8, 8] });
  }, [map, center.lat, center.lng, radiusKm]);
  return null;
}

function ClickToSet({ onChange }: { onChange?: (c: LatLng) => void }) {
  useMapEvents({
    click(e) {
      onChange?.({ lat: Number(e.latlng.lat.toFixed(6)), lng: Number(e.latlng.lng.toFixed(6)) });
    },
  });
  return null;
}

export default function RadiusMapInner({ center, radiusKm, cells = [], points = [], onCenterChange, className }: RadiusMapProps) {
  return (
    <MapContainer
      center={[center.lat, center.lng]}
      zoom={11}
      zoomSnap={0.25}
      scrollWheelZoom={false}
      preferCanvas
      className={className}
      style={{ cursor: onCenterChange ? "crosshair" : undefined }}
      attributionControl
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        maxZoom={19}
      />
      {cells.map((c, i) => (
        <Circle
          key={`${c.lat},${c.lng},${i}`}
          center={[c.lat, c.lng]}
          radius={c.radiusM}
          pathOptions={{ color: "#7C5CFF", weight: 0.6, opacity: 0.45, fillOpacity: 0.025, dashArray: "2 3" }}
          interactive={false}
        />
      ))}
      <Circle
        center={[center.lat, center.lng]}
        radius={radiusKm * 1000}
        pathOptions={{ color: "#00C2FF", weight: 2.5, fillColor: "#00C2FF", fillOpacity: 0.07 }}
        interactive={false}
      />
      {points.map((p) => (
        <CircleMarker
          key={p.id}
          center={[p.lat, p.lng]}
          radius={5}
          pathOptions={{ color: "#fff", weight: 1.5, fillColor: p.hasEmail ? "#10b981" : "#0B1B3A", fillOpacity: 0.95 }}
        >
          <Tooltip>{p.label}</Tooltip>
        </CircleMarker>
      ))}
      <CircleMarker center={[center.lat, center.lng]} radius={7} pathOptions={{ color: "#fff", weight: 3, fillColor: "#00C2FF", fillOpacity: 1 }}>
        <Tooltip permanent={false}>Search centre</Tooltip>
      </CircleMarker>
      <FitToCircle center={center} radiusKm={radiusKm} />
      <ClickToSet onChange={onCenterChange} />
    </MapContainer>
  );
}
