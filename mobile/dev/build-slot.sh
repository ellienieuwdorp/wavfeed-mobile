#!/bin/sh
# Runs one native build at a time on this Mac, at low priority: `build-slot.sh ./gradlew :app:assembleDebug`. A second
# caller, from any checkout, waits its turn. The lock is the kernel's (lockf), so a killed build frees it.
# WAVFEED_BUILD_LOCK names another lock file, to share turns with other projects; exit status 75 means no turn came
# within WAVFEED_BUILD_WAIT seconds.
set -eu
[ $# -ge 1 ] || { echo "usage: build-slot.sh <command> [arguments]"; exit 1; }
# A build the holder starts runs in the holder's turn.
[ -z "${WAVFEED_BUILD_SLOT:-}" ] || exec "$@"
LOCK="${WAVFEED_BUILD_LOCK:-/tmp/wavfeed-build.lock}"
WAIT="${WAVFEED_BUILD_WAIT:-3600}"
/usr/bin/lockf -k -s -t 0 "$LOCK" true ||
  echo "waiting for the build in $(cat "$LOCK"), up to $((WAIT / 60)) minutes" >&2
export WAVFEED_BUILD_SLOT=1
# A Gradle daemon holds its heap for three hours after a build by default; ten minutes still covers a quick rebuild.
export GRADLE_OPTS="-Dorg.gradle.daemon.idletimeout=600000 ${GRADLE_OPTS:-}"
exec /usr/bin/lockf -k -t "$WAIT" "$LOCK" sh -c 'pwd >"$0"; exec nice -n 10 "$@"' "$LOCK" "$@"
