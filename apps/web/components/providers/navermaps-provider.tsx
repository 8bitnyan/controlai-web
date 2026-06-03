'use client';

/**
 * NaverMapsProvider
 *
 * Loads the Naver Maps JavaScript SDK via next/script (strategy="afterInteractive")
 * and exposes a ready/loading/error state to descendants via context.
 *
 * Scoped: wrap ONLY the project-map route and the location-picker surfaces
 * with this provider. It must NOT appear in the root layout.
 *
 * Required env: NEXT_PUBLIC_NAVER_MAP_CLIENT_ID (public, for SDK auth)
 */

import React, { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import Script from 'next/script';

export type NaverMapsStatus = 'loading' | 'ready' | 'error';

interface NaverMapsContextValue {
  status: NaverMapsStatus;
}

const NaverMapsContext = createContext<NaverMapsContextValue>({ status: 'loading' });

export function useNaverMaps(): NaverMapsContextValue {
  return useContext(NaverMapsContext);
}

interface NaverMapsProviderProps {
  children: ReactNode;
}

/**
 * Wraps a subtree with the Naver Maps SDK loader.
 * Children should call `useNaverMaps()` and render only when status === 'ready'.
 */
export function NaverMapsProvider({ children }: NaverMapsProviderProps) {
  const clientId = process.env.NEXT_PUBLIC_NAVER_MAP_CLIENT_ID;

  // Initialise ready immediately if the SDK is already on `window` (e.g. the
  // provider was remounted inside a Dialog portal after the script loaded once).
  const [status, setStatus] = useState<NaverMapsStatus>(() =>
    typeof window !== 'undefined' && window.naver?.maps ? 'ready' : 'loading',
  );

  // `next/script` only fires `onLoad` once for the lifetime of the page. Because
  // this provider is mounted/unmounted with the create-site Dialog (a portal),
  // `onLoad` may never fire on a later open. Poll `window.naver.maps` so we flip
  // to ready regardless of how the script finished loading.
  useEffect(() => {
    if (!clientId || status === 'ready') return;
    let cancelled = false;
    const started = Date.now();
    const timer = window.setInterval(() => {
      if (cancelled) return;
      if (window.naver?.maps) {
        setStatus('ready');
        window.clearInterval(timer);
      } else if (Date.now() - started > 10000) {
        setStatus('error');
        window.clearInterval(timer);
      }
    }, 150);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [clientId, status]);

  // If the env var is missing, surface an immediate error state
  if (!clientId) {
    return (
      <NaverMapsContext.Provider value={{ status: 'error' }}>
        <div className="flex h-full items-center justify-center bg-muted/50 rounded-lg">
          <div className="text-center p-6">
            <p className="text-sm font-medium text-destructive">Naver Maps unavailable</p>
            <p className="text-xs text-muted-foreground mt-1">
              Set <code className="font-mono">NEXT_PUBLIC_NAVER_MAP_CLIENT_ID</code> to enable
              the map.
            </p>
          </div>
        </div>
        {children}
      </NaverMapsContext.Provider>
    );
  }

  return (
    <NaverMapsContext.Provider value={{ status }}>
      <Script
        id="navermaps-sdk"
        src={`https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId=${clientId}&submodules=geocoder`}
        strategy="afterInteractive"
        onReady={() => {
          if (window.naver?.maps) setStatus('ready');
        }}
        onLoad={() => setStatus('ready')}
        onError={() => setStatus('error')}
      />
      {children}
    </NaverMapsContext.Provider>
  );
}
