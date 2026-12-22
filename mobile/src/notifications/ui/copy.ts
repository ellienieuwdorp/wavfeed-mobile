/** Setup and the matching Settings controls (ADR-0031). */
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
  allowIos: 'Allow notifications in Settings › Apps › wavfeed › Notifications.',
  channel: 'Turn on Reminders in your notification settings for wavfeed.',
  channelOff: 'Reminders blocked in system settings',
  retry: 'wavfeed needs permission to show notifications.',
  confirm: 'Turn on notifications',
  off: 'Off',
  on: 'On',
  denied: 'Blocked in system settings',
  unavailable: 'Unavailable in this version of wavfeed.',
  pending: 'Permission needed',
  blocked: 'Your choices are saved. Allow notifications for wavfeed in system settings to receive them.',
  failed: 'Couldn’t change notifications. Try again.',
  delayed: 'Choices saved. Your phone couldn’t update reminders. We’ll retry when you open wavfeed.',
  continue: 'Continue',
  background: 'Scheduled reminders can still arrive. To check for releases while wavfeed is closed, turn on background checks in Settings under New music.',
  backgroundRestricted: 'Scheduled reminders can still arrive. Background App Refresh is off, so wavfeed can only check for releases while it’s open.',
  wishlist: 'Wishlist reminders',
  ask: 'Ask each time',
  always: 'All albums',
  roundup: 'Weekly digest',
  dailyRoundup: 'Daily digest',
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
  empty: 'No pages to show yet. Pages you follow on Bandcamp appear here as wavfeed finds them.',
  noResults: 'No matching pages.',
  failedPages: 'Couldn’t read the pages you follow.',
  full: 'Full releases only',
  all: 'Announcements and full releases',
  back: 'Back',
  collectionCount: (count: number) => `${count} in your collection`,
};

export function clock(minute: number, locale?: string, hours24?: boolean) {
  return timeValue(minute).toLocaleTimeString(locale, { hour: hours24 ? '2-digit' : 'numeric', minute: '2-digit', hourCycle: hours24 === undefined ? undefined : hours24 ? 'h23' : 'h12' });
}

export function timeValue(minute: number) {
  return new Date(2024, 0, 1, 0, minute);
}

export function weekday(day: number, width: 'long' | 'narrow' | 'short' = 'long') {
  return new Date(2024, 0, 7 + day).toLocaleDateString(undefined, { weekday: width });
}
