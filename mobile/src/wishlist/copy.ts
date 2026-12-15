/** The heart's words (DESIGN-UI sections 8 and 12, ADR-0016), from the web's wishlistCopy.ts, until `src/copy.ts` takes them. */
import { Platform } from 'react-native';

const thisDevice = Platform.OS === 'ios' ? 'this iPhone' : 'this phone';

export const wishlistCopy = {
  action: (title: string, on: boolean) =>
    on ? `Remove ${title} from your Bandcamp wishlist` : `Add ${title} to your Bandcamp wishlist`,
  unknown: (title: string) => `Checking your wishlist for ${title}`,
  /** An album's heart names it as one, so a title Track's row reads apart from it. */
  album: (title: string) => `the album ${title}`,
  reminder: {
    offer: (title: string) => `When ${title} comes out`,
    add: 'Remind me',
    cancel: 'Cancel reminder',
  },
  notice: {
    loggedOut: `Bandcamp signed you out on ${thisDevice}, so that didn't reach your wishlist.`,
    notSignedIn: `You aren't signed in to Bandcamp on ${thisDevice}, so that didn't reach your wishlist.`,
    unreachable: "Bandcamp didn't answer, so that didn't reach your wishlist. Try again in a bit.",
    rejected: 'Bandcamp turned that one down. Open the release on Bandcamp to wishlist it there.',
    /** Bandcamp's own reason, the words its site would show in its error note. */
    rejectedSaying: (reason: string) => `Bandcamp turned that one down: ${reason}`,
    other: "That didn't reach your wishlist. Try again in a bit.",
    signIn: 'Sign in',
  },
} as const;
