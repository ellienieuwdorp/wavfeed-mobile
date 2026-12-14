/** Keep the title, shelf and preceding sticky week in the native scroll view. Empty spans
 * occupy the exact offsets of the skipped rows. Only an untouched row leaving the window
 * can lend its view to an incoming Release, and only while scrolling the same snapshot. */
import type { rowMetrics } from './rowMetrics';

type Metrics = ReturnType<typeof rowMetrics>;
type Cell = { index: number; key: string; slot: number | undefined; top: number; sticky: boolean };
export type RowWindow = {
  keys: readonly string[];
  y: number;
  cells: Cell[];
  next: number;
  total: number;
};

export function rowWindow(keys: readonly string[], metrics: Metrics, y: number, height: number, previous?: RowWindow, touched?: ReadonlySet<number>): RowWindow {
  const offset = (index: number) => index === 0 ? 0 : metrics.layout(keys, index).offset;
  const last = keys.length ? metrics.layout(keys, keys.length - 1) : null;
  const total = last ? last.offset + last.length : 0;
  const top = Math.min(Math.max(0, y), Math.max(0, total - height));
  const indices = new Set<number>();
  // Binary search by measured position, including the row straddling the upper edge.
  let start = 0;
  let end = keys.length;
  while (start < end) {
    const mid = (start + end) >>> 1;
    if (offset(mid + 1) <= top - height) start = mid + 1;
    else end = mid;
  }
  if (keys.length) indices.add(0);
  if (keys[1] === 'shelf') indices.add(1);
  for (let i = start - 1; i >= 0; i--) {
    if (keys[i]?.startsWith('week:')) {
      indices.add(i);
      break;
    }
  }
  for (let i = start; i < keys.length && offset(i) < top + 2 * height; i++) indices.add(i);

  const incoming = new Set(Array.from(indices, i => keys[i]));
  const slots = new Map<string, number>();
  const free: number[] = [];
  let next = previous?.next ?? 0;
  for (const cell of previous?.cells ?? []) {
    if (cell.slot === undefined) continue;
    if (incoming.has(cell.key)) slots.set(cell.key, cell.slot);
    else if (previous?.keys === keys && !touched?.has(cell.slot)) free.push(cell.slot);
  }
  const cells: Cell[] = [];
  for (const index of indices) {
    const key = keys[index];
    if (key === undefined) continue;
    const row = /^(item|bought|upcoming|drop):/.test(key);
    const slot = row ? slots.get(key) ?? free.pop() ?? next++ : undefined;
    cells.push({ index, key, slot, top: offset(index), sticky: key.startsWith('week:') });
  }
  // Keep the native children in slot order so a scroll moves frames without detaching views.
  cells.sort((a, b) => (a.slot ?? -1) - (b.slot ?? -1));
  return { keys, y: top, cells, next, total };
}
