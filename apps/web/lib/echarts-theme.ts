/**
 * ECharts theme helper.
 *
 * Reads the project's Tailwind HSL CSS custom properties at runtime (from
 * `globals.css`) and returns an ECharts option fragment that makes charts feel
 * native to the dark/light UI. Consumed by sensor-graph, gauge, and
 * numeric-display widgets.
 *
 * SSR-safe: guards `typeof window` / `getComputedStyle` so Next.js server
 * rendering never crashes. Falls back to sensible dark-mode defaults when CSS
 * variables are unavailable.
 *
 * Token → ECharts role mapping defined in `.slash/design/dashboard-widgets.md`.
 */

/** ECharts option sub-object returned by getEChartsTheme(). */
export interface EChartsThemeOption {
  backgroundColor: string;
  textStyle: { color: string };
  title: { textStyle: { color: string } };
  axisLine: { lineStyle: { color: string } };
  splitLine: { lineStyle: { color: string } };
  tooltip: {
    backgroundColor: string;
    textStyle: { color: string };
    borderColor: string;
  };
  /** Series color palette — array of CSS color strings. */
  color: string[];
}

/** Sane fallback theme values for when CSS vars are unavailable (SSR / unit tests). */
const FALLBACK_THEME: EChartsThemeOption = {
  backgroundColor: 'transparent',
  textStyle: { color: '#94a3b8' },        // muted-foreground dark approx
  title: { textStyle: { color: '#f1f5f9' } }, // foreground dark approx
  axisLine: { lineStyle: { color: '#1e293b' } }, // border dark approx
  splitLine: { lineStyle: { color: 'rgba(30,41,59,0.5)' } },
  tooltip: {
    backgroundColor: '#0f172a',          // popover dark approx
    textStyle: { color: '#f1f5f9' },
    borderColor: '#1e293b',
  },
  color: ['#f1f5f9', '#94a3b8', '#64748b', '#475569', '#334155', '#1e293b'],
};

/**
 * Reads a CSS custom property from `:root` / the active `.dark` context
 * and returns the raw value string (e.g. `"222.2 84% 4.9%"`).
 * Returns `null` when called server-side or if the property is not set.
 */
function readCssVar(name: string): string | null {
  if (typeof window === 'undefined') return null;
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  return value.length > 0 ? value : null;
}

/**
 * Constructs an `hsl(...)` color string from a CSS var name.
 * Returns the fallback when the variable cannot be read.
 */
function hsl(varName: string, fallback: string, alpha?: number): string {
  const raw = readCssVar(varName);
  if (!raw) return fallback;
  if (alpha !== undefined) {
    return `hsl(${raw} / ${alpha})`;
  }
  return `hsl(${raw})`;
}

/**
 * Rotates the hue of a raw HSL value string (e.g. `"222.2 47.4% 11.2%"`) by
 * `degrees` and returns a valid `hsl(...)` CSS color string.
 * Used to generate a distinct multi-series palette from the `--primary` token.
 */
function rotatePrimaryHue(rawHsl: string, degrees: number, alpha?: number): string {
  const parts = rawHsl.split(/\s+/);
  if (parts.length < 3) return `hsl(${rawHsl})`;
  const hPart = parts[0] ?? '0';
  const s = parts[1] ?? '0%';
  const l = parts[2] ?? '0%';
  const h = (parseFloat(hPart) + degrees) % 360;
  const base = `${h} ${s} ${l}`;
  if (alpha !== undefined) return `hsl(${base} / ${alpha})`;
  return `hsl(${base})`;
}

/**
 * Builds a 6-stop color palette from the `--primary` token by rotating its
 * hue at 60° intervals. When `--primary` is unavailable the fallback palette
 * is returned.
 */
function buildPalette(primaryRaw: string | null): string[] {
  if (!primaryRaw) return FALLBACK_THEME.color;
  return [0, 60, 120, 180, 240, 300].map((deg) =>
    rotatePrimaryHue(primaryRaw, deg),
  );
}

/**
 * Returns an ECharts option fragment whose colors are resolved from the active
 * CSS custom properties (dark / light mode).
 *
 * Call this inside a component's render path (after mount) so that
 * `getComputedStyle` reflects the current theme. The result can be spread into
 * `option` passed to `<ReactECharts>`.
 *
 * @example
 * ```tsx
 * const theme = getEChartsTheme();
 * <ReactECharts option={{ ...theme, series: [...] }} />
 * ```
 */
export function getEChartsTheme(): EChartsThemeOption {
  const primaryRaw = readCssVar('--primary');
  const accentFgRaw = readCssVar('--accent-foreground');

  const seriesPalette = buildPalette(primaryRaw);
  // Augment with accent-foreground as a second anchor color when available.
  if (accentFgRaw && seriesPalette.length > 1) {
    seriesPalette[1] = `hsl(${accentFgRaw})`;
  }

  return {
    backgroundColor: 'transparent',

    textStyle: {
      color: hsl('--muted-foreground', FALLBACK_THEME.textStyle.color),
    },

    title: {
      textStyle: {
        color: hsl('--foreground', FALLBACK_THEME.title.textStyle.color),
      },
    },

    // Axis structure — maps to --border (subtle structural lines).
    axisLine: {
      lineStyle: {
        color: hsl('--border', FALLBACK_THEME.axisLine.lineStyle.color),
      },
    },

    // Grid lines — half-opacity border for gentle guidance.
    splitLine: {
      lineStyle: {
        color: hsl('--border', FALLBACK_THEME.splitLine.lineStyle.color, 0.5),
      },
    },

    // Tooltip — uses the popover surface for a native popover feel.
    tooltip: {
      backgroundColor: hsl('--popover', FALLBACK_THEME.tooltip.backgroundColor),
      textStyle: {
        color: hsl(
          '--popover-foreground',
          FALLBACK_THEME.tooltip.textStyle.color,
        ),
      },
      borderColor: hsl('--border', FALLBACK_THEME.tooltip.borderColor),
    },

    color: seriesPalette,
  };
}
