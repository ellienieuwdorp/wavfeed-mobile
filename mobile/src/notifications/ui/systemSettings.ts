/** Open the affected system control without changing the Fan's saved preferences (ADR-0031). */
import { applicationId } from 'expo-application';
import { openSettings } from 'expo-linking';
import { Linking, Platform } from 'react-native';

import { CHANNEL } from '../types';

export async function notificationSettings(channel = false) {
  if (Platform.OS === 'ios') {
    await Linking.openURL('app-settings:notifications').catch(() => openSettings());
    return;
  }
  if (Platform.OS === 'android' && Number(Platform.Version) >= 26 && applicationId) {
    const app = { key: 'android.provider.extra.APP_PACKAGE', value: applicationId };
    const settings = () => Linking.sendIntent('android.settings.APP_NOTIFICATION_SETTINGS', [app]).catch(() => openSettings());
    if (channel) {
      await Linking.sendIntent('android.settings.CHANNEL_NOTIFICATION_SETTINGS', [
        app, { key: 'android.provider.extra.CHANNEL_ID', value: CHANNEL },
      ]).catch(settings);
    } else await settings();
    return;
  }
  await openSettings();
}
