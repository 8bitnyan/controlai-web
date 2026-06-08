import { createContext, useContext } from 'react';
import type { ComponentType } from 'react';

// ─── Marker shape ────────────────────────────────────────────────────────────

export type MarkerStatus = 'online' | 'offline' | 'partial';
export type MarkerKind = 'site' | 'building';

export interface MapMarker {
  id: string;
  lat: number;
  lng: number;
  label: string;
  status: MarkerStatus;
  kind: MarkerKind;
}

// ─── Props contract every map provider component must satisfy ─────────────────

export interface MapWidgetProps {
  center: { lat: number; lng: number };
  zoom: number;
  markers: MapMarker[];
  onMarkerClick?: (id: string) => void;
}

/** React component type that renders a full map given MapWidgetProps. */
export type MapProviderComponent = ComponentType<MapWidgetProps>;

// ─── Provider context ─────────────────────────────────────────────────────────

/**
 * Holds the active `MapProviderComponent` for the subtree.
 * Defaults to `null` — callers must supply a provider or use the
 * `LeafletMapProvider` default directly.
 */
export const MapProviderContext = createContext<MapProviderComponent | null>(null);

/**
 * Returns the active `MapProviderComponent` from context.
 * Throws when called outside a `MapProviderContext.Provider`.
 */
export function useMapProvider(): MapProviderComponent {
  const Provider = useContext(MapProviderContext);
  if (!Provider) {
    throw new Error('useMapProvider must be used within a MapProviderContext.Provider');
  }
  return Provider;
}
