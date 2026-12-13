/**
 * How far text grows with the system text size (review VIS-1), Dynamic Type on iOS and the font scale on Android, both
 * read as React Native's `fontScale`. Each role caps the multiplier: row facts, captions and links at 1.6, heads at 1.3,
 * and words inside a box that does not grow, the player's m:ss times, at 1. The native large title takes Apple's
 * large title size for the text size, capped like a head, because react-native-screens builds it at a fixed 34pt
 * whenever the header sets a colour (RNSScreenStackHeaderConfig.mm), which react-navigation always does.
 */
export type TextScale = 'row' | 'head' | 'fixed';

export const SCALE_CAP: Readonly<Record<TextScale, number>> = { row: 1.6, head: 1.3, fixed: 1 };

/** `size` as it draws under `fontScale` in that role. */
export function scaledSize(size: number, fontScale: number, scale: TextScale): number {
  return size * Math.min(fontScale, SCALE_CAP[scale]);
}

/** A caption title's type, the 15pt title and its default line. */
const CAPTION = { fontSize: 15, lineHeight: 20 } as const;

export type CaptionText = { readonly fontSize: number; readonly lineHeight: number };

export type Caption = {
  numberOfLines: 1 | 2;
  allowFontScaling: boolean;
  style: { fontSize: number; lineHeight: number; includeFontPadding: false } | null;
};

/**
 * The title of a cover or card caption: one line at the default size and up to two above it, whose height the strip
 * holds level (CaptionLevel.tsx, VIS-1). Android 14's nonlinear scaling grows a line past the row cap, so above the
 * default the caption sets size and line already scaled to the cap, with font scaling and font padding off.
 */
export function captionTitle(fontScale: number, text: CaptionText = CAPTION): Caption {
  if (fontScale <= 1) return { numberOfLines: 1, allowFontScaling: true, style: null };
  const at = (size: number) => scaledSize(size, fontScale, 'row');
  return { numberOfLines: 2, allowFontScaling: false, style: { fontSize: at(text.fontSize), lineHeight: at(text.lineHeight), includeFontPadding: false } };
}

/** Apple's large title points per content size category, against React Native's multiplier for it (RCTAccessibilityManager). */
const LARGE_TITLE: readonly (readonly [multiplier: number, points: number])[] = [
  [0.823, 31],
  [0.882, 32],
  [0.941, 33],
  [1, 34],
  [1.118, 36],
  [1.235, 38],
  [1.353, 40],
  [1.786, 44],
  [2.143, 48],
  [2.643, 52],
  [3.143, 56],
  [3.571, 60],
];
const LARGE_TITLE_BASE = 34;
/** The large title at the smallest content size category, the first row above. */
const LARGE_TITLE_SMALLEST = 31;

/** The iOS large title's point size: the system's for the text size, at most 1.3 times the default (44pt, AX1). */
export function largeTitleSize(fontScale: number): number {
  let points = LARGE_TITLE_SMALLEST;
  for (const [multiplier, size] of LARGE_TITLE) if (fontScale >= multiplier - 0.001) points = size;
  return Math.min(points, Math.round(LARGE_TITLE_BASE * SCALE_CAP.head));
}

/** Spend spare phone height on spacing. Give it back to the text at larger system sizes. */
export function onboardingSpace(availableHeight: number, fontScale = 1) {
  const available = availableHeight - 360 * Math.max(0, fontScale - 1);
  return Math.round(Math.min(12, Math.max(0, (available - 580) / 22)));
}
