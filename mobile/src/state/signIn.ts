/** A confirmed Fan may replace the Demo or resume their own history. Publish only after saving both rows (ADR-0020). */
import type { Identity } from '@/bandcamp/wire';
import { isDemoFan } from '@/demo/fan';
import { beginWishlist, retireWishlist } from '@/wishlist/membership';

import { claimStore, patchGather, readStoredIdentity, type SinkDeps } from './gatherSink';

export async function saveSignIn(deps: SinkDeps, identity: Identity, signal: AbortSignal) {
  const { db } = deps;
  const demo = isDemoFan((await readStoredIdentity(db))?.fanId);
  if (signal.aborted) return { kind: 'cancelled' } as const;
  if (demo) await retireWishlist(db);
  const claim = await claimStore(db, identity, demo).finally(() => {
    if (demo) beginWishlist(db);
  });
  if (claim.kind === 'refused') {
    const { username, name, fanId } = claim.owner;
    return { kind: 'refused', owner: username || name || String(fanId) } as const;
  }
  await patchGather(deps, { identity, pausedReason: null, lastError: null, lastStatus: null, unreachedAt: null });
  deps.invalidate();
  return { kind: 'saved' } as const;
}
