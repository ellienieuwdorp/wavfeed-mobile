/** Local reminders only (ADR-0031). The SDK's entry point installs a push token listener, so load individual modules. */
import { uuid } from 'expo';
import { cacheDirectory, copyAsync, deleteAsync } from 'expo-file-system/legacy';
import { cancelAllScheduledNotificationsAsync } from 'expo-notifications/build/cancelAllScheduledNotificationsAsync';
import { cancelScheduledNotificationAsync } from 'expo-notifications/build/cancelScheduledNotificationAsync';
import { dismissNotificationAsync } from 'expo-notifications/build/dismissNotificationAsync';
import { getAllScheduledNotificationsAsync } from 'expo-notifications/build/getAllScheduledNotificationsAsync';
import { getNotificationChannelAsync } from 'expo-notifications/build/getNotificationChannelAsync';
import { getPresentedNotificationsAsync } from 'expo-notifications/build/getPresentedNotificationsAsync';
import { AndroidImportance, AndroidNotificationVisibility } from 'expo-notifications/build/NotificationChannelManager.types';
import { getPermissionsAsync, requestPermissionsAsync } from 'expo-notifications/build/NotificationPermissions';
import { IosAuthorizationStatus } from 'expo-notifications/build/NotificationPermissions.types';
import { SchedulableTriggerInputTypes, type NotificationResponse } from 'expo-notifications/build/Notifications.types';
import {
  addNotificationResponseReceivedListener, clearLastNotificationResponse, DEFAULT_ACTION_IDENTIFIER, getLastNotificationResponse,
} from 'expo-notifications/build/NotificationsEmitter';
import { setNotificationHandler } from 'expo-notifications/build/NotificationsHandler';
import { scheduleNotificationAsync } from 'expo-notifications/build/scheduleNotificationAsync';
import { setNotificationChannelAsync } from 'expo-notifications/build/setNotificationChannelAsync';
import { Platform } from 'react-native';

import { releaseArtUrl, sizedImageUrl } from '@/lib/format';
import { CHANNEL, type Notice, type Permission } from './types';

export function suppressForeground(): void {
  setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false,
    }),
  });
}

export async function authorization(ask: boolean): Promise<Permission> {
  const channels = Platform.OS === 'android' && Number(Platform.Version) >= 26;
  let channel = channels ? await getNotificationChannelAsync(CHANNEL) : null;
  if (channels && !channel && ask) {
    channel = await setNotificationChannelAsync(CHANNEL, {
      name: 'Reminders',
      importance: AndroidImportance.DEFAULT,
      lockscreenVisibility: AndroidNotificationVisibility.PRIVATE,
      showBadge: false,
    });
    if (!channel) return 'unavailable';
  }
  const muted = channel?.importance === AndroidImportance.NONE;
  const runtimePrompt = Platform.OS === 'android' && Number(Platform.Version) >= 33;
  const result = ask && !muted && (runtimePrompt || Platform.OS === 'ios')
    ? await requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: false }, android: {} })
    : await getPermissionsAsync();
  if (result.ios?.status === IosAuthorizationStatus.PROVISIONAL || result.ios?.status === IosAuthorizationStatus.EPHEMERAL) return 'granted';
  if (result.status === 'denied' && (!runtimePrompt || !result.canAskAgain || result.granted)) return 'denied';
  if (muted) return 'channel';
  // Android 13 can report "denied" before the first prompt because notifications are initially off.
  if (channels && !channel && (result.status === 'granted' || (runtimePrompt && result.canAskAgain))) return 'undetermined';
  if (runtimePrompt && result.status !== 'granted' && result.canAskAgain) return 'retryable';
  return result.status;
}

export async function scheduledIds(): Promise<readonly string[]> {
  return (await getAllScheduledNotificationsAsync()).map((request) => request.identifier);
}

// iOS takes ownership of an attachment. Give it a disposable copy, leaving the image cache intact.
async function cover(artId: string | null): Promise<string | null> {
  const url = releaseArtUrl(artId);
  if (Platform.OS !== 'ios' || !url || !cacheDirectory) return null;
  const to = cacheDirectory + uuid.v4() + '.jpg';
  try {
    const { Image } = await import('expo-image');
    for (const width of [210, 150, 350, 700, 100, 1200, 50]) {
      const path = await Image.getCachePathAsync(sizedImageUrl(url, width));
      if (!path || !path.startsWith('/')) continue;
      await copyAsync({ from: 'file://' + path, to });
      return to;
    }
  } catch {
    await discard(to);
  }
  return null;
}

async function discard(uri: string): Promise<void> {
  await deleteAsync(uri, { idempotent: true }).catch(() => {
    // A leftover copy is in the system's purgeable cache.
  });
}

export async function post(identifier: string, { at, title, body, artId }: Notice): Promise<void> {
  const channel = Platform.OS === 'android' ? { channelId: CHANNEL } : null;
  // Expo's iOS date trigger discards milliseconds. A tap before the ledger's due time cannot open its destination.
  const date = Platform.OS === 'ios' ? Math.ceil(at / 1000) * 1000 : at;
  const send = (url?: string) => scheduleNotificationAsync({
    identifier,
    content: {
      title, body,
      ...(url && { attachments: [{ identifier: 'cover', url, type: 'public.jpeg' }] }),
    },
    trigger: at <= Date.now() ? channel : { ...channel, type: SchedulableTriggerInputTypes.DATE, date },
  });
  const image = await cover(artId);
  if (image) {
    try {
      await send(image);
      return;
    } catch {
      // The OS may reject an unreadable or oversized attachment. Retry with text alone.
    } finally {
      await discard(image);
    }
  }
  await send();
}

export async function remove(id: string): Promise<void> {
  try {
    await cancelScheduledNotificationAsync(id);
  } finally {
    await dismissNotificationAsync(id);
  }
}

export async function removeAll(): Promise<void> {
  try {
    await cancelAllScheduledNotificationsAsync();
  } finally {
    try {
      // Android also lists the player's media controls, which Expo marks as foreign.
      const delivered = await getPresentedNotificationsAsync();
      const reminders = delivered.filter(({ request }) => !request.identifier.startsWith('expo-notifications://foreign_notifications'));
      await Promise.all(reminders.map(({ request }) => dismissNotificationAsync(request.identifier)));
    } finally {
      clearLastNotificationResponse();
    }
  }
}

export function subscribe(onTap: (id: string) => void): () => void {
  const seen = new Set<string>();
  function receive(response: NotificationResponse) {
    const id = response.notification.request.identifier;
    if (getLastNotificationResponse()?.notification.request.identifier === id) clearLastNotificationResponse();
    if (response.actionIdentifier !== DEFAULT_ACTION_IDENTIFIER || !id || seen.has(id)) return;
    seen.add(id);
    onTap(id);
  }
  const subscription = addNotificationResponseReceivedListener(receive);
  const last = getLastNotificationResponse();
  if (last) receive(last);
  return () => subscription.remove();
}
