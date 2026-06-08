import { NextRequest, NextResponse } from 'next/server';

/**
 * GET /api/geo/search?query=<address>
 *
 * Server-side Naver forward-geocode proxy (address → coordinates) that keeps
 * NAVER_MAP_CLIENT_SECRET off the browser.
 *
 * Returns: { results: Array<{ address: string; roadAddress: string | null; latitude: number; longitude: number }> }
 *
 * Degrades gracefully if credentials are absent or the query is empty —
 * returns { results: [] }.
 */
export interface GeoSearchResult {
  address: string;
  roadAddress: string | null;
  latitude: number;
  longitude: number;
}

export async function GET(req: NextRequest) {
  const query = req.nextUrl.searchParams.get('query')?.trim();

  if (!query) {
    return NextResponse.json({ results: [] });
  }

  const clientId = process.env.NAVER_MAP_CLIENT_ID;
  const clientSecret = process.env.NAVER_MAP_CLIENT_SECRET;

  // Degrade gracefully when server credentials are not configured
  if (!clientId || !clientSecret) {
    return NextResponse.json({ results: [] });
  }

  try {
    const url = `https://maps.apigw.ntruss.com/map-geocode/v2/geocode?query=${encodeURIComponent(query)}`;

    const res = await fetch(url, {
      headers: {
        'x-ncp-apigw-api-key-id': clientId,
        'x-ncp-apigw-api-key': clientSecret,
      },
    });

    if (!res.ok) {
      return NextResponse.json({ results: [] });
    }

    interface NaverGeocodeResponse {
      addresses?: Array<{
        roadAddress?: string;
        jibunAddress?: string;
        x?: string; // longitude
        y?: string; // latitude
      }>;
    }

    const data = (await res.json()) as NaverGeocodeResponse;

    const results: GeoSearchResult[] = (data.addresses ?? [])
      .map((a) => {
        const longitude = a.x != null ? parseFloat(a.x) : NaN;
        const latitude = a.y != null ? parseFloat(a.y) : NaN;
        if (Number.isNaN(latitude) || Number.isNaN(longitude)) return null;
        return {
          address: a.jibunAddress || a.roadAddress || query,
          roadAddress: a.roadAddress || null,
          latitude,
          longitude,
        };
      })
      .filter((r): r is GeoSearchResult => r !== null);

    return NextResponse.json({ results });
  } catch {
    return NextResponse.json({ results: [] });
  }
}
