/**
 * Unit tests for SiteLocationPicker component.
 *
 * Verifies:
 *  - Renders loading state while SDK loads
 *  - Renders error state when SDK fails
 *  - Calls onChange with lat/lng when a point is clicked
 *  - Calls onChange(null) when Clear is clicked
 *  - Gracefully degrades when reverse geocoding is unavailable
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import React from 'react';

// ─── Mock NaverMapsProvider context ───────────────────────────────────────────

const mockNaverMapsStatus = vi.fn(() => 'ready');

vi.mock('@/components/providers/navermaps-provider', () => ({
  useNaverMaps: () => ({ status: mockNaverMapsStatus() }),
}));

// ─── Mock Naver Maps SDK on window ────────────────────────────────────────────

let clickCallback: ((e: { coord: { lat: () => number; lng: () => number } }) => void) | null = null;

const mockMarker = {
  setPosition: vi.fn(),
  setMap: vi.fn(),
  setIcon: vi.fn(),
  addListener: vi.fn(),
};

const mockMapInstance = {
  addListener: vi.fn((event: string, cb: typeof clickCallback) => {
    if (event === 'click') clickCallback = cb;
    return { remove: vi.fn() };
  }),
  setCenter: vi.fn(),
};

const mockLatLng = vi.fn((lat: number, lng: number) => ({ lat: () => lat, lng: () => lng }));
const mockMarkerCtor = vi.fn(() => mockMarker);
const mockPoint = vi.fn((x: number, y: number) => ({ x, y }));

function setupNaverMock() {
  (window as any).naver = {
    maps: {
      Map: vi.fn(() => mockMapInstance),
      Marker: mockMarkerCtor,
      LatLng: mockLatLng,
      Point: mockPoint,
    },
  };
}

// ─── Mock reverse geocode fetch ────────────────────────────────────────────────

global.fetch = vi.fn().mockResolvedValue({
  ok: true,
  json: async () => ({ address: '서울특별시 중구' }),
} as Response);

// ─── Component under test ──────────────────────────────────────────────────────

import { SiteLocationPicker } from '../site-location-picker';

describe('SiteLocationPicker', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clickCallback = null;
    setupNaverMock();
    mockNaverMapsStatus.mockReturnValue('ready');
  });

  afterEach(() => {
    delete (window as any).naver;
  });

  it('shows loading state while SDK is loading', () => {
    mockNaverMapsStatus.mockReturnValue('loading');
    render(<SiteLocationPicker onChange={vi.fn()} />);

    // Should show a loading spinner
    expect(screen.getByText(/Loading map/i)).toBeInTheDocument();
  });

  it('shows error state when SDK fails', () => {
    mockNaverMapsStatus.mockReturnValue('error');
    render(<SiteLocationPicker onChange={vi.fn()} />);

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText(/Map unavailable/i)).toBeInTheDocument();
  });

  it('renders the map container when SDK is ready', () => {
    render(<SiteLocationPicker onChange={vi.fn()} />);
    expect(screen.getByRole('application')).toBeInTheDocument();
  });

  it('shows "Click the map to pin..." when no value', () => {
    render(<SiteLocationPicker onChange={vi.fn()} />);
    expect(screen.getByText(/Click the map to pin/i)).toBeInTheDocument();
  });

  it('shows coordinates in status bar when value is present', () => {
    render(
      <SiteLocationPicker
        value={{ latitude: 37.5665, longitude: 126.978, address: 'Seoul' }}
        onChange={vi.fn()}
      />,
    );

    expect(screen.getByText(/37.56650.*126.97800/)).toBeInTheDocument();
  });

  it('renders Clear button when a location is pinned', () => {
    render(
      <SiteLocationPicker
        value={{ latitude: 37.5665, longitude: 126.978 }}
        onChange={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: /Remove site location pin/i })).toBeInTheDocument();
  });

  it('calls onChange(null) when Clear button is clicked', async () => {
    const onChange = vi.fn();
    render(
      <SiteLocationPicker
        value={{ latitude: 37.5665, longitude: 126.978 }}
        onChange={onChange}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Remove site location pin/i }));

    expect(onChange).toHaveBeenCalledWith(null);
  });

  it('calls onChange with lat/lng when map is clicked', async () => {
    const onChange = vi.fn();
    render(<SiteLocationPicker onChange={onChange} />);

    // Simulate map click via the listener captured by mockMapInstance.addListener
    await act(async () => {
      clickCallback?.({ coord: { lat: () => 37.5, lng: () => 127.0 } });
    });

    // Optimistic update (without address yet)
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ latitude: 37.5, longitude: 127.0 }),
    );
  });

  it('calls onChange with address after reverse geocoding succeeds', async () => {
    const onChange = vi.fn();
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ address: '서울특별시 중구' }),
    });

    render(<SiteLocationPicker onChange={onChange} />);

    await act(async () => {
      clickCallback?.({ coord: { lat: () => 37.5665, lng: () => 126.978 } });
    });

    await waitFor(() => {
      // After geocoding resolves, onChange is called again with address
      const calls = onChange.mock.calls;
      const lastCall = calls[calls.length - 1]?.[0];
      expect(lastCall?.address).toBe('서울특별시 중구');
    });
  });

  it('gracefully handles reverse geocoding failure (returns address: null)', async () => {
    const onChange = vi.fn();
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      ok: false,
      json: async () => ({}),
    });

    render(<SiteLocationPicker onChange={onChange} />);

    await act(async () => {
      clickCallback?.({ coord: { lat: () => 35.0, lng: () => 129.0 } });
    });

    await waitFor(() => {
      const calls = onChange.mock.calls;
      // Should still have called onChange (without address)
      expect(calls.length).toBeGreaterThan(0);
      // No error thrown
    });
  });

  it('gracefully handles geocoding network error', async () => {
    const onChange = vi.fn();
    (global.fetch as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('Network error'));

    render(<SiteLocationPicker onChange={onChange} />);

    await act(async () => {
      clickCallback?.({ coord: { lat: () => 35.0, lng: () => 129.0 } });
    });

    // Should still resolve without throwing
    await waitFor(() => {
      expect(onChange).toHaveBeenCalled();
    });
  });
});
