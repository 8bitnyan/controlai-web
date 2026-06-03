/**
 * Minimal TypeScript declarations for the Naver Maps JavaScript SDK.
 * The SDK is loaded via <Script> tag (no npm package).
 *
 * This is a pure ambient declaration file (no exports) so that the `naver`
 * namespace and the `Window.naver` property are available globally in the
 * TypeScript compiler without any imports.
 *
 * Only the APIs used in this project are typed.
 * See full docs: https://navermaps.github.io/maps.js.ncp/docs/
 */

// ─── Global window augmentation ───────────────────────────────────────────────

interface Window {
  naver?: typeof naver;
}

// ─── Naver Maps SDK namespace ──────────────────────────────────────────────────

declare namespace naver {
  namespace maps {
    // ─── Core classes ──────────────────────────────────────────────────────────

    class LatLng {
      constructor(lat: number, lng: number);
      lat(): number;
      lng(): number;
    }

    class Point {
      constructor(x: number, y: number);
      x: number;
      y: number;
    }

    class Size {
      constructor(width: number, height: number);
      width: number;
      height: number;
    }

    // ─── Map ───────────────────────────────────────────────────────────────────

    interface MapOptions {
      center?: LatLng;
      zoom?: number;
      minZoom?: number;
      maxZoom?: number;
      mapTypeId?: string;
      zoomControl?: boolean;
      zoomControlOptions?: {
        position?: string;
        style?: string;
      };
      scaleControl?: boolean;
      mapDataControl?: boolean;
    }

    interface MapEventListener {
      remove(): void;
    }

    class Map {
      constructor(element: string | HTMLElement, options?: MapOptions);
      setCenter(latlng: LatLng): void;
      getCenter(): LatLng;
      panTo(latlng: LatLng): void;
      setZoom(zoom: number): void;
      getZoom(): number;
      destroy(): void;
      addListener(
        eventName: string,
        handler: (event: { coord: LatLng; latlng?: LatLng; point?: Point }) => void,
      ): MapEventListener;
    }

    /** Static event utilities. */
    namespace Event {
      function removeListener(listener: MapEventListener): void;
      function addListener(
        target: Map | Marker,
        eventName: string,
        handler: (...args: unknown[]) => void,
      ): MapEventListener;
    }

    // ─── Marker ────────────────────────────────────────────────────────────────

    interface MarkerIcon {
      url?: string;
      content?: string | HTMLElement;
      size?: Size;
      anchor?: Point;
    }

    interface MarkerOptions {
      position: LatLng;
      map?: Map | null;
      title?: string;
      icon?: MarkerIcon | string;
      zIndex?: number;
      clickable?: boolean;
      draggable?: boolean;
    }

    class Marker {
      constructor(options: MarkerOptions);
      setPosition(latlng: LatLng): void;
      getPosition(): LatLng;
      setMap(map: Map | null): void;
      setTitle(title: string): void;
      setIcon(icon: MarkerIcon | string): void;
      addListener(
        eventName: string,
        handler: (event: MouseEvent) => void,
      ): MapEventListener;
    }

    // ─── InfoWindow ────────────────────────────────────────────────────────────

    interface InfoWindowOptions {
      content: string | HTMLElement;
      borderWidth?: number;
      disableAnchor?: boolean;
      backgroundColor?: string;
      borderColor?: string;
    }

    class InfoWindow {
      constructor(options: InfoWindowOptions);
      open(map: Map, anchor?: Marker): void;
      close(): void;
      setContent(content: string | HTMLElement): void;
    }

    // ─── Services (reverse geocoding) ─────────────────────────────────────────

    namespace Service {
      type ReverseGeocodeStatus = 'OK' | 'ERROR' | 'ZERO_RESULTS' | 'REQUEST_DENIED';

      const Status: {
        OK: 'OK';
        ERROR: 'ERROR';
        ZERO_RESULTS: 'ZERO_RESULTS';
      };

      interface ReverseGeocodeResultItem {
        address: string;
        addrdetail: {
          sido: string;
          sigugun: string;
          dongmyun: string;
          rest: string;
        };
      }

      interface ReverseGeocodeResponse {
        result: { items: ReverseGeocodeResultItem[] };
        v2: {
          address: {
            roadAddress: string;
            jibunAddress: string;
          };
        };
      }

      function reverseGeocode(
        options: { coords: LatLng; orders?: string },
        callback: (status: ReverseGeocodeStatus, response: ReverseGeocodeResponse) => void,
      ): void;
    }
  }
}
