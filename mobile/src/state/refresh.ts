/** A pull requests one gather. The native gesture releases immediately. The tab header follows the whole chain. */
import { useNotice } from '@/components/noticeState';
import { copy } from '@/copy';
import { turnedOnHaptic } from '@/lib/haptics';
import { useSharing } from '@/tally/Sharing';

import { useAppState } from './appState';
import { gatherRunning } from './gather';
import { readStoredGather } from './gatherSink';
import { standingOf, unreached } from './standing';

export function useRefresh(tab: 'feed' | 'releases' | 'settings') {
  const { db, runGather, gather } = useAppState();
  const { show } = useNotice();
  const { track } = useSharing();
  const enabled = standingOf(gather.identity, gather.pausedReason) === 'connected';
  const onRefresh = () => {
    if (!enabled || gatherRunning()) return;
    turnedOnHaptic();
    const pulledAt = Date.now();
    // The existing Tally's Settings slot keeps its wire name.
    track({ name: 'feed_refreshed', props: { from: tab === 'settings' ? 'gather_now' : tab, hit_ceiling: false } });
    void runGather('refresh')
      .then(async () => {
        const state = await readStoredGather(db);
        if (unreached(state) && (state.unreachedAt ?? 0) >= pulledAt) show({ code: 'unreachable', text: copy.notice.unreachable });
      })
      .catch(() => undefined);
  };
  return {
    enabled, refreshing: false, onRefresh, tintColor: 'transparent', colors: ['transparent'],
    progressBackgroundColor: 'transparent', progressViewOffset: -160,
  };
}
