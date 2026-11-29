/**
 * Captions level along a strip (review VIS-1): above the default text size a cover's or card's title, and a cover's
 * date line, may take two lines (captionTitle). Each tile reports the lines each caption laid out, and every tile holds
 * the strip's most for that caption, so one wrapped title lowers every line under the titles and a strip of one-line
 * titles reserves no second line. A count stays held for a tile a list has unmounted, until the tile leaves the strip.
 */
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { useWindowDimensions, type TextProps } from 'react-native';

import { captionTitle, type CaptionText } from '@/theme/textSize';

export type CaptionSlot = 'title' | 'date';

type Level = { readonly lines: (slot: CaptionSlot) => number; readonly report: (id: string, lines: number) => void };

const LevelContext = createContext<Level | null>(null);

const idOf = (tile: string, slot: CaptionSlot) => `${slot}:${tile}`;

/** `tiles` are the keys of the strip's tiles now, in any order. */
export function CaptionLevel({ tiles, children }: { tiles: readonly string[]; children: ReactNode }) {
  const [laid, setLaid] = useState<ReadonlyMap<string, number>>(() => new Map());
  const report = useCallback((id: string, lines: number) => setLaid((held) => (held.get(id) === lines ? held : new Map(held).set(id, lines))), []);
  const joined = tiles.join('\n');
  const level = useMemo<Level>(() => {
    const present = joined === '' ? [] : joined.split('\n');
    return { lines: (slot) => present.reduce((most, tile) => Math.max(most, laid.get(idOf(tile, slot)) ?? 1), 1), report };
  }, [joined, laid, report]);
  return <LevelContext.Provider value={level}>{children}</LevelContext.Provider>;
}

/** A caption's Type props in a CaptionLevel: the caption's lines, and above the default size the strip's height for them. */
export function useLevelCaption(tile: string, slot: CaptionSlot, text?: CaptionText): Pick<TextProps, 'numberOfLines' | 'allowFontScaling' | 'style' | 'onTextLayout'> {
  const { fontScale } = useWindowDimensions();
  const level = useContext(LevelContext);
  const caption = captionTitle(fontScale, text);
  if (caption.style === null || level === null) return caption;
  const id = idOf(tile, slot);
  return {
    numberOfLines: caption.numberOfLines,
    allowFontScaling: caption.allowFontScaling,
    style: { ...caption.style, minHeight: level.lines(slot) * caption.style.lineHeight },
    onTextLayout: (event) => level.report(id, Math.min(caption.numberOfLines, event.nativeEvent.lines.length)),
  };
}
