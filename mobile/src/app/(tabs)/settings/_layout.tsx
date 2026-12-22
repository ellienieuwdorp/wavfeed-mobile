/** Settings pushes the Bandcamp account, Notifications and its Pages under a native navigation bar (ADR-0031). */
import { AccountProvider } from '@/components/AccountProfile';
import { TabStack } from '@/components/TabStack';
import { copy } from '@/copy';
import { words } from '@/notifications/ui/copy';
import { NotificationFlow } from '@/notifications/ui/Flow';

/** A link or Feed's invitation straight to a pushed screen still has Settings to go back to. */
export const unstable_settings = { anchor: 'index' };

const PUSHED = [
  { name: 'account', title: copy.settings.account },
  { name: 'notifications/index', title: words.title },
  { name: 'notifications/pages', title: words.pages },
];

export default function Layout() {
  return (
    <AccountProvider>
      <NotificationFlow settings>
        <TabStack tab="settings" pushed={PUSHED} />
      </NotificationFlow>
    </AccountProvider>
  );
}
