/** A tab band tucks a point behind the waveform's reserved space. The native driver
 * moves only the heading, up to the point where its rule meets the following section. */
export const TUCK = 1;
export const TAB_PAD = 8;
export const WEEK_LINE = 14;
const WEEK_HEIGHT = 2 * TAB_PAD + WEEK_LINE + 1;
export const TITLE_SCALE = 0.75;

// UIKit starts at -safeTop. A pull leaves the title pinned and the indicator just below it.
export function indicatorInset(cover: number, extension: number, offset: number, safeTop: number) {
  'worklet';
  return cover + Math.max(0, extension - Math.max(0, offset + safeTop));
}

export function sectionGeometry(height: number, heading: number, target: number, link: number) {
  // A second line of title or a link below it keeps its space. Lift only the
  // spare padding around a single line, leaving the full link target in flow.
  const lift = Math.max(0, target - Math.max(WEEK_HEIGHT, link + 8));
  const travel = Math.max(0, height - (heading - lift));
  return { lift, travel };
}

type TitleLayout = {
  start: number;
  run: number;
  top: number;
  height: number;
  baseline: number;
  center: number;
  ratio: number;
  slot: number;
  width: number;
  reduce: boolean;
};

// Fit the full-size glyphs to the space left by the status. Scale around their
// baseline and translate the whole row so the status stays aligned at its own size.
export function titleGeometry({ start, run, top, height, baseline, center, ratio, slot, width, reduce }: TitleLayout) {
  const expanded = slot && width ? Math.min(1, slot / width) : 1;
  const pinned = Math.min(expanded, ratio);
  const offset = baseline - height / 2;
  const rest = (expanded - 1) * offset;
  const docked = center - top - height / 2 + (pinned - 1) * offset;
  // With Reduce Motion, switch sizes as the bottom padding scrolls away.
  const pivot = start + run / 3;
  const inputRange = reduce ? [start, pivot, pivot, start + run] : [start, start + run];
  const between = (from: number, to: number) => ({
    inputRange,
    outputRange: reduce ? [from, from, to, to] : [from, to],
    extrapolate: 'clamp' as const,
  });
  return { scale: between(expanded, pinned), shift: between(rest, docked) };
}
