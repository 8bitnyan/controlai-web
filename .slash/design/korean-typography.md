# Korean Typography

## Current State
The project currently uses `next/font/google` with the `Inter` typeface (`subsets: ['latin']`). 
Since Inter does not contain Korean glyphs, any Korean text (like "현장" or "브로커") falls back to system fonts (Apple SD Gothic Neo on macOS, Malgun Gothic on Windows). 

## Recommendation: Import a Korean Font
Relying on system fallback can result in inconsistent line heights and varying font weights across operating systems, breaking the exactness of the data-dense UI.

We strongly recommend importing **Noto Sans KR** via `next/font/google` (or adding **Pretendard** via local fonts) to ensure consistent bilingual rendering alongside Inter.

### Example Setup (`app/layout.tsx`)
```tsx
import { Inter, Noto_Sans_KR } from 'next/font/google';

const inter = Inter({ 
  subsets: ['latin'], 
  variable: '--font-inter' 
});

const notoSansKr = Noto_Sans_KR({ 
  subsets: ['latin'], 
  weight: ['400', '500', '600', '700'], 
  variable: '--font-noto-sans-kr' 
});

// In the body tag:
// <body className={`${inter.variable} ${notoSansKr.variable} font-sans`}>
```
Ensure your `tailwind.config.ts` incorporates these CSS variables into the `sans` font family.

## Bilingual Tone & Layout Pairings
- **English/Korean Pairing**: When mixing English and Korean (e.g., "All Sites (현장)"), ensure there is a clear space before the opening parenthesis.
- **Line Heights**: Korean glyphs are visually denser and taller than Latin characters. If a paragraph looks cramped, step up the line height (e.g., `leading-relaxed` or `leading-7`).
- **Heading Weights**: Korean text rendered in `font-bold` (`700`) can appear muddy or overly heavy compared to English text. Consider using `font-semibold` (`600`) or `font-medium` (`500`) for Korean page titles and dialog headers to maintain a clean aesthetic.
- **Critical Copy**: For destructive actions like the Org delete copy ("이 작업은 되돌릴 수 없습니다. 모든 프로젝트와 현장이 영구적으로 삭제됩니다."), use `text-sm text-destructive font-medium` to ensure legibility and impact.

## Reference
- Decision 14: Korean delete copy localization.
- Decision 4: Korean-first labels on UI surfaces.
