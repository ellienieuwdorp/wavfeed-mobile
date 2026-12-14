/** A native push lets an interactive back gesture return to the same notification choices (ADR-0031). */
import { Redirect, Stack } from 'expo-router';

import { NotificationFlow } from '@/notifications/ui/Flow';
import { useAppState } from '@/state/appState';
import { standingOf } from '@/state/standing';

export default function Layout() {
  const { gather } = useAppState();
  if (standingOf(gather.identity, gather.pausedReason) !== 'connected') return <Redirect href="/" />;
  return (
    <NotificationFlow key={gather.identity?.fanId}>
      <Stack screenOptions={{ headerShown: false }} />
    </NotificationFlow>
  );
}
