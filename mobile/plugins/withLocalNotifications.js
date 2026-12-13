/** Only local notifications are used. Disable automatic token registration by the Android messaging library (ADR-0031). */
const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins');

module.exports = (config) => withAndroidManifest(config, (mod) => {
  const app = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults);
  for (const key of ['firebase_messaging_auto_init_enabled', 'firebase_analytics_collection_enabled']) {
    AndroidConfig.Manifest.addMetaDataItemToMainApplication(app, key, 'false');
  }
  return mod;
});
