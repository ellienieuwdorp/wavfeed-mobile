/** A native push lets an interactive back gesture return to the same setup draft (ADR-0031). */
import { Stack } from 'expo-router';

import { NotificationFlow } from '@/notifications/ui/Flow';
import { useAppState } from '@/state/appState';

export default function Layout() {
  return (
    <NotificationFlow key={useAppState().gather.identity?.fanId}>
      <Stack screenOptions={{ headerShown: false }} />
    </NotificationFlow>
  );
}
