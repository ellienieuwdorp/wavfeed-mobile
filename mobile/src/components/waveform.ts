/** A single sampled signal for the pull, rebound and sync. The baseline stays fixed above sticky content. */
export const SIGNAL_ROOM = 8;
export const BASE = 10;
export const INK_WIDTH = 2.6;
const RANGE = SIGNAL_ROOM - INK_WIDTH / 2;

function windowAt(x: number) {
  'worklet';
  return Math.abs(x) >= 1 ? 0 : 0.5 + 0.5 * Math.cos(Math.PI * x);
}

export function waveform(
  width: number, distance: number, touch: number, armed: number, release: number,
  fraction: number, phase: number, level: number, recent: number,
) {
  'worklet';
  if (distance < 0.1 && !(level || release || recent)) return `M0 ${BASE}H${width}`;
  // The higher partials come through on the return, while the line is still bent.
  const blend = Math.min(1, distance / 54);
  const fine = 1 - blend * blend * (3 - 2 * blend);
  const strength = Math.max(level, release) * Math.sqrt(Math.min(1, (1 - fraction) * 12));
  const wide = Math.max(recent, release);
  // Contract the same envelope onto the filled edge. A fresh check holds it open.
  const edge = Math.max(32, Math.min(width - 32, width * fraction));
  const center = edge + (width / 2 - edge) * wide;
  const radius = Math.min(width * 0.32, 78) * (1 - wide) + width * 0.5 * wide;
  const step = 3.5;
  const steps = Math.round(width / step);
  const local = distance < 0.1 && wide === 0;
  const first = local ? Math.max(0, Math.floor((center - radius) / step)) : 0;
  const last = local ? Math.min(steps, Math.ceil((center + radius) / step)) : steps;
  const time = phase * Math.PI * 2;
  const volume = Math.min(28, distance * 0.32) * (0.78 + 0.22 * armed);
  const swing = 0.9 * Math.sin(time);
  let d = `M0 ${BASE}H${first * step}`;
  let y = BASE;
  for (let i = first + 1; i < last; i++) {
    const x = step * i;
    const u = x / width;
    let next = BASE;
    if (distance >= 0.1) {
      const spread = windowAt(2 * u - 1);
      // The thumb shifts the sound under it without moving either endpoint.
      const offset = x - width * (touch - 0.5) * 0.25 * spread;
      const weight = Math.sin(Math.PI * u) * (0.18 + 0.36 * spread + 0.64 * windowAt((u - touch) / 0.25));
      const tone = 0.66 * Math.sin(offset * 0.205) + 0.35 * Math.sin(offset * 0.353) + 0.22 * Math.sin(offset * 0.484);
      next += distance * 0.47 * (1 - (2 * u - 1) ** 6) + volume * weight * tone;
    }
    if (fine > 0) {
      // A fundamental and two beating partials. Vary their phase in place so
      // the progress point never seems to travel unless the fill itself moves.
      const envelope = windowAt((x - center) / radius) * strength;
      const tone = 0.68 * Math.sin(x * 0.37 + swing)
        + 0.48 * Math.sin(x * 0.56 - time) + 0.34 * Math.sin(x * 0.213 + time * 2);
      next += fine * envelope * RANGE * Math.tanh(tone * 1.5) * Math.min(1, x / 20, (width - x) / 20);
    }
    // Joining adjacent midpoints keeps a continuous tangent and bounds every crest by its samples.
    d += `Q${x - step} ${Math.round(y * 100) / 100} ${x - step / 2} ${Math.round((y + next) * 50) / 100}`;
    y = next;
  }
  const end = last === steps ? width : last * step;
  return d + `Q${(last - 1) * step} ${Math.round(y * 100) / 100} ${end} ${BASE}H${width}`;
}
