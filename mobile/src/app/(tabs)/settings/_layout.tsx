/** Settings pushes the Bandcamp account under a native navigation bar. */
import { AccountProvider } from '@/components/AccountProfile';
import { TabStack } from '@/components/TabStack';
import { copy } from '@/copy';

const PUSHED = [{ name: 'account', title: copy.settings.account }];

export default function Layout() {
  return <AccountProvider><TabStack tab="settings" pushed={PUSHED} /></AccountProvider>;
}
