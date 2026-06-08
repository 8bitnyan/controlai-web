'use client';

// Leaflet CSS must be imported once, here in the dynamically-loaded module so
// it never runs on the server (ssr:false guarantees that).
import 'leaflet/dist/leaflet.css';

import L from 'leaflet';
import { MapContainer, TileLayer, Marker, Popup } from 'react-leaflet';
import type { MapWidgetProps, MarkerStatus } from './types';

// ─── Fix broken default marker icons in Next.js/webpack bundlers ─────────────
// The standard bundler-friendly workaround: point to CDN-hosted assets so we
// never rely on webpack's asset pipeline resolving the PNG files.
L.Marker.prototype.options.icon = L.icon({
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png',
  iconRetinaUrl:
    'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon-2x.png',
  shadowUrl:
    'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png',
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
});

// ─── Status-coloured div icon ─────────────────────────────────────────────────

const STATUS_HEX: Record<MarkerStatus, string> = {
  online: '#22c55e',
  offline: '#6b7280',
  partial: '#f59e0b',
};

function buildStatusIcon(status: MarkerStatus): L.DivIcon {
  const bg = STATUS_HEX[status];
  return L.divIcon({
    className: '', // reset Leaflet's default white-box class
    html: `<span style="
      display:block;
      width:14px;height:14px;
      border-radius:50%;
      background:${bg};
      border:2px solid rgba(255,255,255,0.9);
      box-shadow:0 0 4px rgba(0,0,0,.45);
    "></span>`,
    iconSize: [14, 14],
    iconAnchor: [7, 7],
    popupAnchor: [0, -10],
  });
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function LeafletMapInner({
  center,
  zoom,
  markers,
  onMarkerClick,
}: MapWidgetProps) {
  return (
    <>
      {/*
        Dark-tile filter: invert OSM tiles then rotate hue back so map colours
        are readable in dark mode — no custom tile provider or API key needed.
      */}
      <style>{`
        .leaflet-tile-pane {
          filter: invert(100%) hue-rotate(180deg) brightness(95%) contrast(90%);
        }
      `}</style>

      <MapContainer
        center={[center.lat, center.lng]}
        zoom={zoom}
        style={{ height: '100%', width: '100%' }}
        scrollWheelZoom={false}
        attributionControl={true}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        {markers.map((marker) => (
          <Marker
            key={marker.id}
            position={[marker.lat, marker.lng]}
            icon={buildStatusIcon(marker.status)}
            eventHandlers={
              onMarkerClick ? { click: () => onMarkerClick(marker.id) } : undefined
            }
          >
            <Popup>
              <strong>{marker.label}</strong>
              <br />
              <span style={{ textTransform: 'capitalize' }}>{marker.kind}</span> ·{' '}
              <span style={{ textTransform: 'capitalize' }}>{marker.status}</span>
            </Popup>
          </Marker>
        ))}
      </MapContainer>
    </>
  );
}
