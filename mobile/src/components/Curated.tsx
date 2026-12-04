/**
 * The Curated Feed's three modules (DESIGN-UI section 5): the cover strip of new Releases from pages you follow, the
 * Bought-by cards with their heart, and the review quotes, each under a head whose "View more" opens the full view. The
 * art plays (PlayArt, DESIGN-UI section 11), a cover's captions inside its control, and a card's or a quote's body
 * plays around the faces, the heart and the fan's name, which keep their own presses. The art's label says a card's
 * and a quote's words, so a screen reader skips the lines. A long press opens the row menu. Android takes the canvas's
 * Expressive shapes: 12dp covers, 16dp cards.
 */
import { openURL } from 'expo-linking';
import { Platform, Pressable, StyleSheet, useWindowDimensions, View, type AccessibilityActionEvent, type ViewStyle } from 'react-native';

import { boughtOnPhrase, boughtThisPhrase, buyersPhrase, copy, creditText, fanName, releasedOnPhrase, sep, spokenFacts, tracksOutPhrase, tracksOutBadge } from '@/copy';
import { isDemoFan } from '@/demo/fan';
import type { BoughtItem, CuratedQuote, FeedItem, NewItem } from '@/domain/views';
import { notOutYet } from '@/domain/newReleases';
import { fanPageUrl } from '@/lib/format';
import { useAppState } from '@/state/appState';
import { pressedOpacity, ripple, useTokens, type Palette } from '@/theme/tokens';
import { releaseHeart } from '@/wishlist/target';

import { AvatarStack } from './AvatarStack';
import { useLevelCaption } from './CaptionLevel';
import { Heart } from './Heart';
import { PlayArt } from './PlayArt';
import { artistOf, creditOf, playableItemType, usePlay } from './playable';
import { RowMenu, RowSurface } from './RowMenu';
import { Type } from './Type';

const ios = Platform.OS === 'ios';
export const COVER = { size: ios ? 132 : 136, radius: ios ? 6 : 12 } as const;
export const COVER_DATE = { fontSize: 13, lineHeight: 18 } as const;
const LEVEL_BLANK = '\u00a0';

/** Lines a screen reader skips, since the art's label says them. */
const UNSPOKEN = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const;

export function releaseKey(item: Pick<FeedItem, 'itemType' | 'itemId'>): string {
  return `${item.itemType}:${item.itemId}`;
}

/** The title and "View more" share a row; when the larger text sizes leave no room, "View more" wraps under the title (review VIS-1). */
export function ModuleHead({ title, more }: { title: string; more?: () => void }) {
  const { c, type } = useTokens();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', columnGap: 12, rowGap: 4, paddingHorizontal: type.gutter, marginBottom: 12 }}>
      <Type scale="head" accessibilityRole="header" style={{ flexShrink: 1, fontSize: type.moduleHead, fontWeight: ios ? '700' : '600', color: c.ink }}>{title}</Type>
      {more ? (
        <Pressable accessibilityRole="link" accessibilityLabel={copy.feed.viewMoreOf(title)} hitSlop={{ top: 14, bottom: 14, left: 12, right: 12 }} android_ripple={ripple(c.track, 40)} onPress={more} style={({ pressed }) => ({ opacity: pressedOpacity(pressed) })}>
          <Type style={{ fontSize: ios ? 15 : 14, fontWeight: '500', color: c.accentText }}>{copy.feed.viewMore}</Type>
        </Pressable>
      ) : null}
    </View>
  );
}

/** A Release not out yet with some Tracks out carries its "1/4" on the art, and its label says "1 of 4 tracks"; a released one's count says nothing new. */
function partial(item: FeedItem, now: Date): { badge: string | null; spoken: string | undefined } {
  if (!notOutYet(item, now)) return { badge: null, spoken: undefined };
  return { badge: tracksOutBadge(item.numStreamableTracks, item.numTracks), spoken: tracksOutPhrase(item.numStreamableTracks, item.numTracks) ?? undefined };
}

export function CoverTile({ item, now }: { item: NewItem; now: Date }) {
  const { c } = useTokens();
  const title = useLevelCaption(releaseKey(item), 'title');
  const date = useLevelCaption(releaseKey(item), 'date', COVER_DATE);
  const released = releasedOnPhrase(item, now);
  const { badge, spoken } = partial(item, now);
  return (
    <RowMenu release={item}>
      {(openMenu) => (
        <PlayArt release={item} {...COVER} onLongPress={openMenu} badge={badge} spoken={spokenFacts([item.pageName, released, spoken])} style={{ width: COVER.size }}>
          <View style={{ gap: 2, marginTop: 8 }}>
            <Type {...title} style={[{ fontSize: 15, fontWeight: ios ? '600' : '500', color: c.ink }, title.style]}>{item.title}</Type>
            <Type numberOfLines={1} style={{ fontSize: 13, color: c.sub }}>{item.pageName}</Type>
            <Type {...date} style={[{ fontSize: COVER_DATE.fontSize, color: c.sub }, date.style]}>{released ?? LEVEL_BLANK}</Type>
          </View>
        </PlayArt>
      )}
    </RowMenu>
  );
}

/** The card's heart: the Release's key, its title for the label, and the surface it sits on. */
function heartFor(release: FeedItem) {
  return { item: releaseHeart({ itemType: playableItemType(release.itemType), itemId: release.itemId, title: release.title }), surface: 'row' as const };
}

/** The heart's icon sits on the card's padding line; its 44pt or 48dp target reaches into the padding and the row gap (DESIGN-UI section 12). */
const HEART_REACH = ios ? -12 : -13;

/** The 20pt faces press 2pt above, off the credit line, and down to the sentence: 44pt on iOS, 48dp on Android (VIS-13, DESIGN-UI section 11). */
const FACES_SLOP = { top: 2, bottom: ios ? 22 : 26, left: 8, right: 8 };

export const SENTENCE = ios ? { fontSize: 13, lineHeight: 18 } : { fontSize: 14, lineHeight: 20 };
const CARD_RADIUS = ios ? 14 : 16;
export const CARD_ART = { size: 88, radius: ios ? 8 : 12 } as const;

export function cardSurface(c: Palette): ViewStyle {
  return { backgroundColor: c.surface, borderRadius: CARD_RADIUS, borderCurve: ios ? 'continuous' : undefined, borderWidth: StyleSheet.hairlineWidth, borderColor: c.borderLight, padding: 14, gap: 10 };
}

export function OverlapPanel({ item, since, now }: { item: BoughtItem; since: string; now: Date }) {
  const { c } = useTokens();
  const lines = useWindowDimensions().fontScale > 1 ? 2 : 1;
  const play = usePlay();
  const credit = creditOf(item);
  const { badge, spoken: count } = partial(item, now);
  const buyers = buyersPhrase(item.buyers);
  const bought = boughtThisPhrase(item.firstBoughtAt, item.latestStoryDate, since, now);
  return (
    <RowMenu release={item} boughtBy={item.buyers}>
      {(openMenu) => (
        <RowSurface open={openMenu} onPress={() => play(item)} radius={CARD_RADIUS} style={cardSurface(c)}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <PlayArt release={item} {...CARD_ART} onLongPress={openMenu} badge={badge} named={copy.titleBy(item.title, credit.artist)} spoken={spokenFacts([credit.extra, count, buyers + bought])} />
            <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
              <Type {...UNSPOKEN} numberOfLines={lines} style={{ fontSize: 16, fontWeight: ios ? '600' : '500', color: c.ink }}>{item.title}</Type>
              <Type {...UNSPOKEN} numberOfLines={lines} style={{ fontSize: 13, color: c.sub }}>{creditText(credit)}</Type>
              <View style={{ flexDirection: 'row' }}>
                <AvatarStack fans={item.buyers} ring={c.surface} opens hitSlop={FACES_SLOP} />
              </View>
            </View>
            <View style={{ marginHorizontal: HEART_REACH }}>
              <Heart {...heartFor(item)} />
            </View>
          </View>
          <Type {...UNSPOKEN} lineBreakStrategyIOS="push-out" style={[SENTENCE, { color: c.sub }]}>
            <Type style={{ fontWeight: '600', color: c.ink }}>{buyers}</Type>
            {bought}
          </Type>
        </RowSurface>
      )}
    </RowMenu>
  );
}

/** The fan's name opens their Bandcamp page as the Bought by sheet does, not in the Demo; its line is a spoken link. */
function useFanLink(quote: CuratedQuote) {
  const linked = !isDemoFan(useAppState().gather.identity?.fanId);
  const open = () => void openURL(fanPageUrl(quote.fan)).catch(() => undefined);
  if (!linked) return { open: undefined, line: UNSPOKEN };
  const line = {
    accessible: true,
    accessibilityRole: 'link',
    accessibilityLabel: copy.boughtBy.fanPage(quote.fan.username),
    // VoiceOver's double tap touches the element's centre, past the name, unless the element takes the tap itself.
    onAccessibilityTap: open,
    accessibilityActions: ios ? undefined : [{ name: 'activate' }],
    onAccessibilityAction: (event: AccessibilityActionEvent) => {
      if (event.nativeEvent.actionName === 'activate') open();
    },
  } as const;
  return { open, line };
}

export function QuoteLine({ quote, now }: { quote: CuratedQuote; now: Date }) {
  const { c, type } = useTokens();
  const play = usePlay();
  const fan = useFanLink(quote);
  const said = copy.feed.quoted(quote.text);
  const boughtOn = boughtOnPhrase(quote.date, now);
  return (
    <RowMenu release={quote.item}>
      {(openMenu) => (
        <RowSurface open={openMenu} onPress={() => play(quote.item)} style={{ flexDirection: 'row', gap: 12, paddingHorizontal: type.gutter, paddingVertical: 12 }}>
          <PlayArt release={quote.item} size={56} radius={ios ? 6 : 8} onLongPress={openMenu} named={copy.titleBy(quote.item.title, artistOf(quote.item))} spoken={spokenFacts([fanName(quote.fan), boughtOn, said])} />
          <View style={{ flex: 1, gap: 4 }}>
            <View {...fan.line}>
              <Type lineBreakStrategyIOS="push-out" style={{ fontSize: 13, lineHeight: ios ? 18 : 20, color: c.sub }}>
                <Type onPress={fan.open} onLongPress={fan.open === undefined ? undefined : openMenu} accessibilityRole={fan.open === undefined ? undefined : 'link'} style={{ fontWeight: '600', color: c.ink }}>{fanName(quote.fan)}</Type>
                {copy.feed.quoteOn}
                <Type style={{ fontWeight: '400', color: c.ink }}>{quote.item.title}</Type>
                {sep + [artistOf(quote.item), boughtOn].join(sep)}
              </Type>
            </View>
            <Type {...UNSPOKEN} lineBreakStrategyIOS="push-out" style={{ fontSize: 15, lineHeight: ios ? 20 : 22, fontStyle: 'italic', color: c.ink }}>{said}</Type>
          </View>
        </RowSurface>
      )}
    </RowMenu>
  );
}
