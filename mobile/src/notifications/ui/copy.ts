/** Setup, examples and the matching Settings controls (ADR-0031). */
export const words = {
  title: 'Notifications',
  setup: 'What would you like to hear about?',
  skip: 'Not now',
  confirm: 'Turn on notifications',
  save: 'Save choices',
  continue: 'Continue to Feed',
  preview: 'Preview',
  example: 'Sample preview',
  app: 'wavfeed',
  lock: 'Titles and artists may appear on your lock screen. You can change these choices in Settings.',
  off: 'Off',
  on: 'On',
  denied: 'Blocked in system settings',
  unavailable: 'Notifications are unavailable in this version of wavfeed.',
  pending: 'Permission needed',
  request: 'Allow notifications',
  blocked: 'Your choices are saved. Allow notifications for wavfeed in system settings to receive them.',
  failed: 'Couldn’t change notifications. Try again.',
  background: 'Scheduled reminders work without Background updates. New music may take longer to appear when updates are off.',
  wishlist: 'Wishlist reminders',
  wishlistDetail: 'When an album you wishlist comes out.',
  ask: 'Ask each time',
  always: 'Always',
  out: 'Out now',
  roundup: 'New releases',
  roundupDetail: 'A roundup from pages you follow.',
  weekly: 'Weekly',
  daily: 'Daily',
  week: 'Weekly roundup',
  day: 'Daily roundup',
  weekday: 'Day of the week',
  time: 'Delivery time',
  custom: 'Custom time',
  friday: 'Bandcamp Friday',
  fridayDetail: 'When Bandcamp waives its share of sales.',
  alternative: 'During Bandcamp Friday',
  next: (at: string) => `Next reminder · ${at}`,
  waiting: 'No upcoming Bandcamp Friday dates are listed yet.',
  pages: 'Pages you follow',
  select: 'Choose pages',
  count: (n: number) => n === 1 ? '1 page selected' : `${n} pages selected`,
  pageHelp: 'Get an alert when a page you choose announces or releases music.',
  search: 'Search pages you follow',
  empty: 'No pages to show yet. Pages you follow on Bandcamp appear here as wavfeed finds them.',
  noResults: 'No matching pages.',
  failedPages: 'Couldn’t read the pages you follow.',
  full: 'Full releases only',
  all: 'Announcements and full releases',
  back: 'Back',
  pageId: (id: string) => `Page ${id}`,
};

export function clock(minute: number, locale?: string) {
  return timeValue(minute).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
}

export function timeValue(minute: number) {
  return new Date(2024, 0, 1, 0, minute);
}

export function weekday(day: number) {
  return new Date(2024, 0, 7 + day).toLocaleDateString(undefined, { weekday: 'long' });
}

export function occurrence(date: Date) {
  return date.toLocaleString(undefined, {
    weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  });
}
