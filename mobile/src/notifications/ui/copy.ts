/** Setup and the matching Settings controls (ADR-0031). */
import { thisDevice } from '@/copy';

export const words = {
  title: 'Notifications',
  invitation: 'New release alerts',
  invitationDetail: 'Get a weekly digest or pick artists and labels for individual alerts.',
  invitationAction: 'Choose notifications',
  dismissInvitation: 'Dismiss new release alerts suggestion',
  wishlistCount: (count: number) => `${count} on your wishlist`,
  intro: 'Choose when you’d like to hear about new music. You can change this in Settings.',
  enable: 'Enable notifications',
  topics: 'Notify me about',
  paused: 'Notifications are off in wavfeed Settings.',
  allow: 'Allow notifications for wavfeed in system settings.',
  channel: 'Turn on Reminders in your notification settings for wavfeed.',
  channelOff: 'Reminders blocked in system settings',
  retry: 'wavfeed needs permission to show notifications.',
  confirm: 'Done',
  off: 'Off',
  empty: 'No alerts selected',
  on: 'On',
  denied: 'Blocked in system settings',
  unavailable: 'Unavailable in this version of wavfeed.',
  pending: 'Permission needed',
  blocked: `Notifications are blocked on ${thisDevice}.`,
  openSettings: 'Open Settings',
  failed: 'Couldn’t change notifications. Try again.',
  delayed: 'Choices saved. Your phone couldn’t update reminders. We’ll retry when you open wavfeed.',
  continue: 'Continue',
  background: 'Background checks are off in wavfeed, so it only finds new releases while it’s open. Scheduled reminders can still arrive.',
  backgroundRestricted: 'Background App Refresh is off in system settings, so wavfeed only finds new releases while it’s open. Scheduled reminders can still arrive.',
  wishlist: 'Wishlist reminders',
  ask: 'Ask each time',
  always: 'All albums',
  roundup: 'Release digest',
  details: {
    friday: 'Artists and labels keep 100% after processing fees.',
    combined: 'One alert on Bandcamp Fridays.',
    roundup: 'New music from pages you follow.',
    wishlist: 'When an album on your wishlist is out in full.',
  },
  repeat: 'Repeat',
  weekly: 'Weekly',
  daily: 'Daily',
  time: 'Time',
  every: (day: string) => `Every ${day}`,
  everyDay: 'Every day',
  everyFriday: 'Every Bandcamp Friday',
  hour: 'Hour',
  minute: 'Minute',
  timing: 'Reminder time',
  dismiss: 'Cancel',
  setTime: (day: string, time: string) => `Set for ${day} at ${time}`,
  friday: 'Bandcamp Friday',
  waiting: 'No upcoming Bandcamp Friday dates are listed yet.',
  pages: 'Pages you follow',
  releaseAlerts: 'Release alerts',
  pageCount: (n: number) => n === 1 ? '1 page' : `${n} pages`,
  count: (n: number): string => `${words.pageCount(n)} selected`,
  pageHelp: 'Pick artists and labels for release alerts.',
  search: 'Search pages you follow',
  searchCount: (n: number) => n === 1 ? 'Search 1 page' : `Search ${n} pages`,
  emptyPages: 'No pages to show yet. Pages you follow on Bandcamp appear here as wavfeed finds them.',
  noResults: 'No matching pages.',
  failedPages: 'Couldn’t read the pages you follow.',
  full: 'Full releases only',
  all: 'Announcements and full releases',
  back: 'Back',
  collectionCount: (count: number) => `${count} in your collection`,
};

/** Hours in the phone's 24-hour setting, or the locale's own when it is not known. */
export function clockHour(hours24?: boolean) {
  return { hour: hours24 ? '2-digit' : 'numeric', hourCycle: hours24 === undefined ? undefined : hours24 ? 'h23' : 'h12' } as const;
}

export function clock(minute: number, locale?: string, hours24?: boolean) {
  return timeValue(minute).toLocaleTimeString(locale, { ...clockHour(hours24), minute: '2-digit' });
}

export function timeValue(minute: number) {
  return new Date(2024, 0, 1, 0, minute);
}

export function weekday(day: number, width: 'long' | 'narrow' | 'short' = 'long', locale?: string) {
  return new Date(2024, 0, 7 + day).toLocaleDateString(locale, { weekday: width });
}

/** Two letters per weekday from Sunday, or the locale's own narrow names where two letters repeat, as in Arabic. */
export function weekdayMarks(locale?: string) {
  const days = [0, 1, 2, 3, 4, 5, 6];
  const pairs = days.map((day) => Array.from(weekday(day, 'short', locale)).slice(0, 2).join(''));
  return new Set(pairs).size === 7 ? pairs : days.map((day) => weekday(day, 'narrow', locale));
}
