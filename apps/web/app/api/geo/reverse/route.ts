import { NextRequest, NextResponse } from 'next/server';

/**
 * GET /api/geo/reverse?lat=<lat>&lng=<lng>
 *
 * Server-side Naver reverse-geocode proxy that keeps NAVER_MAP_CLIENT_SECRET
 * off the browser.
 *
 * Returns: { address: string | null }
 *
 * Degrades gracefully if credentials are absent — returns { address: null }.
 */
export async function GET(req: NextRequest) {
  const lat = req.nextUrl.searchParams.get('lat');
  const lng = req.nextUrl.searchParams.get('lng');

  if (!lat || !lng) {
    return NextResponse.json({ address: null }, { status: 400 });
  }

  const latNum = parseFloat(lat);
  const lngNum = parseFloat(lng);

  if (
    Number.isNaN(latNum) ||
    Number.isNaN(lngNum) ||
    latNum < -90 ||
    latNum > 90 ||
    lngNum < -180 ||
    lngNum > 180
  ) {
    return NextResponse.json({ address: null }, { status: 400 });
  }

  const clientId = process.env.NAVER_MAP_CLIENT_ID;
  const clientSecret = process.env.NAVER_MAP_CLIENT_SECRET;

  // Degrade gracefully when server credentials are not configured
  if (!clientId || !clientSecret) {
    return NextResponse.json({ address: null });
  }

  try {
    const url = `https://naveropenapi.apigw.ntruss.com/map-reversegeocode/v2/gc?coords=${lngNum},${latNum}&output=json&orders=addr,roadaddr`;

    const res = await fetch(url, {
      headers: {
        'X-NCP-APIGW-API-KEY-ID': clientId,
        'X-NCP-APIGW-API-KEY': clientSecret,
      },
    });

    if (!res.ok) {
      return NextResponse.json({ address: null });
    }

    interface NaverReverseResult {
      results?: Array<{
        region?: {
          area1?: { name?: string };
          area2?: { name?: string };
          area3?: { name?: string };
          area4?: { name?: string };
        };
        land?: { name?: string; number1?: string; number2?: string };
      }>;
    }

    const data = await res.json() as NaverReverseResult;
    const result = data.results?.[0];
    if (!result) return NextResponse.json({ address: null });

    const region = result.region;
    const parts = [
      region?.area1?.name,
      region?.area2?.name,
      region?.area3?.name,
      region?.area4?.name,
      result.land?.name,
      result.land?.number1,
    ]
      .filter(Boolean)
      .join(' ');

    return NextResponse.json({ address: parts || null });
  } catch {
    return NextResponse.json({ address: null });
  }
}
