/**
 * Limits Android's backups and phone-to-phone transfers to the SQLite store (ADR-0020), so the WebView's cookie jar,
 * which holds the Identity Cookie, stays on the phone, and expo-updates' downloads do not use up the 25 MB a Google
 * Drive backup may hold. Android 12 and later read `dataExtractionRules`, older versions `fullBackupContent`.
 */
const { mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

// expo-sqlite's folder under filesDir.
const STORE = '<include domain="file" path="SQLite" />';

const FILES = {
  'backup_rules.xml': `<?xml version="1.0" encoding="utf-8"?>
<full-backup-content>
  ${STORE}
</full-backup-content>
`,
  'data_extraction_rules.xml': `<?xml version="1.0" encoding="utf-8"?>
<data-extraction-rules>
  <cloud-backup>
    ${STORE}
  </cloud-backup>
  <device-transfer>
    ${STORE}
  </device-transfer>
</data-extraction-rules>
`,
};

module.exports = (config) => {
  const withFiles = withDangerousMod(config, [
    'android',
    (mod) => {
      const xml = join(mod.modRequest.platformProjectRoot, 'app/src/main/res/xml');
      mkdirSync(xml, { recursive: true });
      for (const [name, contents] of Object.entries(FILES)) writeFileSync(join(xml, name), contents);
      return mod;
    },
  ]);
  return withAndroidManifest(withFiles, (mod) => {
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults);
    application.$['android:fullBackupContent'] = '@xml/backup_rules';
    application.$['android:dataExtractionRules'] = '@xml/data_extraction_rules';
    return mod;
  });
};
