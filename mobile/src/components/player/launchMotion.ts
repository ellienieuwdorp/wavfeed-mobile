/** The launch cutout and the colour behind it share a single clock (ADR-0020). */
const PULLBACK_MS = 125;
const ZOOM_MS = 310;
export const LAUNCH_MS = PULLBACK_MS + ZOOM_MS;
const SHORTEN_MS = 75;
const ACCESSORY_FADE_MS = 280;
const OVERLAP_MS = 205;
const REST_SCALE = 0.89;
const CREST_Y = (448 - 510) / 11.2;

// The backing stays opaque through at least 205 ms of the shorter wave. UIKit can
// finish fading in the accessory behind it. Without a wave, keep the full wait.
export function launchTiming(returning: boolean, accessory: boolean, animate: boolean) {
  const duration = animate ? LAUNCH_MS - (returning ? SHORTEN_MS : 0) : 0;
  const delay = accessory ? ACCESSORY_FADE_MS - (animate ? OVERLAP_MS : 0) : 0;
  return { delay, duration };
}

// A disc slightly smaller than the 8.57pt stroke must reach the farthest corner.
export function launchTarget(width: number, height: number): number {
  return Math.hypot(width, height + 2 * Math.abs(CREST_Y)) / 8;
}

function smooth(t: number): number {
  'worklet';
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

export function launchFrame(elapsed: number, target: number, height: number, returning = false) {
  'worklet';
  // Catch up in the first 200 ms, then keep the original edge speed and fade.
  const ms = returning ? elapsed + SHORTEN_MS * smooth(elapsed / 200) : elapsed;
  // The wave flattens a little as it draws back. Both legs meet at zero velocity.
  const pull = smooth(ms / PULLBACK_MS);
  const release = ms - PULLBACK_MS;
  const compression = pull * (1 - smooth(release / 70));
  const scale = release < 0
    ? 1 - (1 - REST_SCALE) * pull
    : REST_SCALE * (target / REST_SCALE) ** smooth(release / ZOOM_MS);

  // The sides of the crest open below its centre. Lift it until they pass the edges.
  const opening = Math.max(0, (scale - 1) / (target - 1));
  const lift = 0.8 * height * opening * (1 - opening) ** 4;
  // Keep the side strokes solid. Bring the page up through the widening centre.
  const reveal = smooth((Math.sqrt(opening) - 0.34) / 0.66);
  return {
    scaleX: scale,
    scaleY: scale * (1 - 0.12 * compression),
    translateY: CREST_Y + 2 * compression - lift,
    backingOpacity: 1 - reveal,
  };
}
