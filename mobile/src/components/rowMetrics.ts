/** Mixed week headings and tall shelves skew FlatList's average height. After a fold a measured
 * cell can leave a gap in its offset estimates. A missed window boundary then means the end of
 * the list. Keep one contiguous range per list, using native heights as they arrive. */
type Kind = 'header' | 'shelf' | 'week' | 'gap' | 'row';
function kind(key: string): Kind {
  if (key === 'header' || key === 'shelf') return key;
  if (key === 'nomatch') return 'header';
  if (key.startsWith('week:')) return 'week';
  if (key.startsWith('gap:')) return 'gap';
  return 'row';
}

export function rowMetrics(minHeight: number) {
  const size = { header: 64, shelf: 248, week: 31, gap: 36, row: minHeight };
  const heights = new Map<string, number>();
  let list: ArrayLike<string> | null = null;
  let offsets = [0];
  return {
    measure(this: void, key: string, height: number) {
      if (!(height > 0) || heights.get(key) === height) return false;
      const which = kind(key);
      // The title and credit are single lines. Learn the current text scale
      // from the row, while an individual week heading can wrap independently.
      if (which === 'row') {
        // Adjacent cells can round to different physical pixels.
        if (Math.abs(height - size.row) < 0.5) return false;
        size.row = height;
      } else {
        const previous = heights.get(key) ?? size[which];
        if (Math.abs(height - previous) < 0.5) return false;
        heights.set(key, height);
      }
      offsets = [0];
      return true;
    },
    layout(this: void, keys: ArrayLike<string> | null | undefined, index: number) {
      if (keys && keys !== list) {
        list = keys;
        offsets = [0];
      }
      while (offsets.length <= index + 1) {
        const key = keys?.[offsets.length - 1] ?? '';
        const height = heights.get(key) ?? size[kind(key)];
        offsets.push((offsets.at(-1) ?? 0) + height);
      }
      const offset = offsets[index] ?? 0;
      return { index, offset, length: (offsets[index + 1] ?? offset) - offset };
    },
  };
}
