/**
 * Zero-cost client-side ambient RGB extraction for Discover backdrop glow.
 * Uses base64 blur previews when present (no cross-origin fetch, zero extra bandwidth)
 * and falls back deterministically to curated editorial tones.
 */

export const FALLBACK_TONE_RGB: readonly string[] = [
  '159, 18, 57',  // Deep Velvet Rose
  '30, 64, 175',  // Slate Cobalt
  '154, 52, 18',  // Terracotta Amber
  '4, 120, 87',   // Forest Jade
  '67, 56, 202',  // Indigo Ink
];

export function getFallbackAmbientRgb(toneIndex: number = 0): string {
  const safeIndex = Math.abs(Math.floor(toneIndex)) % FALLBACK_TONE_RGB.length;
  return FALLBACK_TONE_RGB[safeIndex] || FALLBACK_TONE_RGB[0];
}

export async function extractAmbientRgbFromDataUrl(
  dataUrl?: string | null,
  fallbackToneIndex: number = 0
): Promise<string> {
  const fallback = getFallbackAmbientRgb(fallbackToneIndex);
  if (
    typeof dataUrl !== 'string' ||
    !/^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/i.test(dataUrl) ||
    typeof document === 'undefined' ||
    typeof Image === 'undefined'
  ) {
    return fallback;
  }

  return new Promise<string>((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 8;
        canvas.height = 8;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(fallback);
          return;
        }
        ctx.drawImage(img, 0, 0, 8, 8);
        const { data } = ctx.getImageData(0, 0, 8, 8);
        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        let weightSum = 0;

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const a = data[i + 3];
          if (a < 32) continue;
          const lum = (r + g + b) / 3;
          // Ignore pitch black and blown-out white pixels when weighting ambient color
          if (lum < 18 || lum > 242) continue;
          const maxC = Math.max(r, g, b);
          const minC = Math.min(r, g, b);
          const satWeight = 1 + (maxC - minC) / 128;
          rSum += r * satWeight;
          gSum += g * satWeight;
          bSum += b * satWeight;
          weightSum += satWeight;
        }

        if (weightSum <= 0) {
          resolve(fallback);
          return;
        }

        const r = Math.min(220, Math.max(42, Math.round(rSum / weightSum)));
        const g = Math.min(220, Math.max(36, Math.round(gSum / weightSum)));
        const b = Math.min(220, Math.max(44, Math.round(bSum / weightSum)));
        resolve(`${r}, ${g}, ${b}`);
      } catch {
        resolve(fallback);
      }
    };
    img.onerror = () => resolve(fallback);
    img.src = dataUrl;
  });
}
