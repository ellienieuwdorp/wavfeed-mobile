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
  paused: 'Notifications are off in wavfeed Settings.',
  allow: 'Allow notifications in system settings.',
  allowIos: 'Allow notifications in Settings › Apps › wavfeed › Notifications.',
  confirm: 'Turn on notifications',
  off: 'Off',
  on: 'On',
  denied: 'Blocked in system settings',
  unavailable: 'Notifications are unavailable in this version of wavfeed.',
  pending: 'Permission needed',
  blocked: 'Your choices are saved. Allow notifications for wavfeed in system settings to receive them.',
  failed: 'Couldn’t change notifications. Try again.',
  delayed: 'Choices saved. Your phone couldn’t update reminders. We’ll retry when you open wavfeed.',
  continue: 'Continue',
  background: 'With Background updates off, reminders still arrive. New releases may appear later.',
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
  count: (n: number) => n === 1 ? '1 page selected' : `${n} pages selected`,
  pageHelp: 'Pick artists and labels for release alerts.',
  search: 'Search pages you follow',
  searchCount: (n: number) => n === 1 ? 'Search 1 page' : `Search ${n} pages`,
  incomplete: 'Some pages may be missing.',
  empty: 'No pages to show yet. Pages you follow on Bandcamp appear here as wavfeed finds them.',
  noResults: 'No matching pages.',
  failedPages: 'Couldn’t read the pages you follow.',
  full: 'Full releases only',
  all: 'Announcements and full releases',
  back: 'Back',
  pageId: (id: string) => `Page ${id}`,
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
