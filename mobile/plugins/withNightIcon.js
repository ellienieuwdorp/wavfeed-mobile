/** Android resolves the adaptive foreground by appearance. Tint the existing monochrome mask without changing the launcher's themed layer. */
const { mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { withDangerousMod } = require('expo/config-plugins');

module.exports = (config) => withDangerousMod(config, [
  'android',
  (mod) => {
    const dir = join(mod.modRequest.platformProjectRoot, 'app/src/main/res/mipmap-night-anydpi-v26');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'ic_launcher_foreground.xml'), `<bitmap xmlns:android="http://schemas.android.com/apk/res/android"
    android:src="@mipmap/ic_launcher_monochrome"
    android:tint="#1e2024"
    android:gravity="fill" />
`);
    return mod;
  },
]);
