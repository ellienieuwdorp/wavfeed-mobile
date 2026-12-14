/** A pull requests one gather. The gesture releases immediately (ADR-0030). The tab header follows the whole chain. */
import { useNotice } from '@/components/noticeState';
import { copy } from '@/copy';
import { SAMPLE_MODE } from '@/dev/sampleMode';
import { playSampleRefresh, sampleRunning, useSampleRefresh } from '@/dev/sampleRefresh';
import { turnedOnHaptic } from '@/lib/haptics';
import { useSharing } from '@/tally/Sharing';

import { useAppState } from './appState';
import { gatherRunning, useSyncRunning } from './gather';
import { readStoredGather } from './gatherSink';
import { standingOf, unreached } from './standing';

export function useRefresh(tab: 'feed' | 'releases' | 'settings') {
  const { db, runGather, gather } = useAppState();
  const { show } = useNotice();
  const { track } = useSharing();
  const running = useSyncRunning();
  const preview = useSampleRefresh();
  const busy = running || preview?.finishedAt === null;
  const enabled = standingOf(gather.identity, gather.pausedReason) === 'connected';
  const onRefresh = () => {
    if (!enabled || gatherRunning() || sampleRunning()) return;
    turnedOnHaptic();
    if (SAMPLE_MODE) {
      void playSampleRefresh();
      return;
    }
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
  return { enabled, busy, onRefresh };
}
