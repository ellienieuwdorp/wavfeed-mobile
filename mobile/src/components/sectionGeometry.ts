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
