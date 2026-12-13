/** A confirmed Fan may replace the Demo or resume their own history. Publish only after saving both rows (ADR-0020). */
import type { Identity } from '@/bandcamp/wire';
import { isDemoFan } from '@/demo/fan';
import { offerSetup } from '@/notifications/ui/firstRun';
import { emptyStore } from '@/store/schema';
import { beginWishlist, retireWishlist } from '@/wishlist/membership';

import { patchGather, readStoredIdentity, writeIdentity, type SinkDeps } from './gatherSink';

export async function saveSignIn(deps: SinkDeps, identity: Identity, signal: AbortSignal) {
  const { db } = deps;
  const held = await readStoredIdentity(db);
  if (signal.aborted) return { kind: 'cancelled' } as const;
  if (held !== null && isDemoFan(held.fanId)) {
    await retireWishlist(db);
    try {
      await emptyStore(db);
    } finally {
      beginWishlist(db);
    }
  } else if (held !== null && held.fanId !== identity.fanId) {
    return { kind: 'refused', owner: held.username || held.name || String(held.fanId) } as const;
  }
  await writeIdentity(db, identity);
  if (held === null || isDemoFan(held.fanId)) await offerSetup(db, identity.fanId).catch(() => undefined);
  await patchGather(deps, { identity, pausedReason: null, lastError: null, lastStatus: null, unreachedAt: null });
  deps.invalidate();
  return { kind: 'saved' } as const;
}
