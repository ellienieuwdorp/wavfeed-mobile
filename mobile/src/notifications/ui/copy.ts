/** Setup and the matching Settings controls (ADR-0031). */
export const words = {
  title: 'Notifications',
  skip: 'Not now',
  confirm: 'Turn on notifications',
  save: 'Save choices',
  off: 'Off',
  on: 'On',
  denied: 'Blocked in system settings',
  unavailable: 'Notifications are unavailable in this version of wavfeed.',
  pending: 'Permission needed',
  request: 'Allow notifications',
  blocked: 'Your choices are saved. Allow notifications for wavfeed in system settings to receive them.',
  failed: 'Couldn’t change notifications. Try again.',
  delayed: 'Choices saved. Your phone couldn’t update reminders. We’ll retry when you open wavfeed.',
  retry: 'Try again',
  continue: 'Continue',
  background: 'With Background updates off, reminders still arrive. New releases may appear later.',
  wishlist: 'Wishlist reminders',
  ask: 'Ask each time',
  always: 'Always',
  roundup: 'New releases',
  weekday: 'Repeat',
  time: 'Time',
  done: 'Done',
  enable: 'Turn on',
  cancel: 'Cancel',
  every: (day: string) => `Every ${day}`,
  everyDay: 'Every day',
  askDetail: 'Choose which albums to hear about when you add them to your wishlist.',
  alwaysDetail: 'Get a reminder for every wishlisted album when it comes out.',
  edit: (title: string) => `Edit ${title}`,
  next: (at: string) => `Next reminder · ${at}`,
  custom: 'Custom time',
  friday: 'Bandcamp Friday',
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

export function occurrence(date: Date, locale?: string) {
  return date.toLocaleString(locale, {
    weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  });
}
