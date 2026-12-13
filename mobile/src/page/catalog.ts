/** A press asks for one public discography through the paced session, sharing the Sweep's backoff without scheduling a Sweep (ADR-0017, ADR-0031). */
import type { SQLiteDatabase } from 'expo-sqlite';

import type { BandcampSession } from '@/bandcamp/session';
import { isDemoFan } from '@/demo/fan';
import { parseBandDetails } from '@/domain/parseBandDetails';
import { afterAnswer, backedOff } from '@/fetcher/backoff';
import type { AppState } from '@/state/appState';
import { createGatherSink } from '@/state/gatherSink';

import { pageId } from './page';

type Request = Pick<AppState, 'db' | 'putRaw' | 'invalidate' | 'setGather'> & {
  session: Pick<BandcampSession, 'fetchBandDetails'>;
  gather: Pick<AppState['gather'], 'identity'>;
};
type Outcome = 'loaded' | 'failed' | 'unavailable';
const pending = new WeakMap<SQLiteDatabase, Map<string, Promise<Outcome>>>();

async function readOnce(app: Request, bandId: string): Promise<Outcome> {
  const identity = app.gather.identity;
  if (!identity || isDemoFan(identity.fanId) || !pageId(bandId)) return 'unavailable';
  const page = await app.db.getFirstAsync(
    'select 1 from pages p left join follows f on f.band_id = p.band_id where p.band_id = ? and f.band_id is null',
    [bandId],
  );
  if (!page) return 'unavailable';
  const sink = createGatherSink(app);
  const family = 'band_details';
  if (backedOff(await sink.readBackoff(family), Date.now())) return 'failed';
  const answer = await app.session.fetchBandDetails(Number(bandId));
  const held = await sink.readBackoff(family);
  const next = afterAnswer(held, family, answer, Date.now());
  if (held !== next) await sink.writeBackoff(family, next);
  if (answer.kind !== 'ok') return 'failed';
  if (answer.value.kind === 'gone') return 'unavailable';
  await app.putRaw(answer.value.document);
  return parseBandDetails(answer.value.document.payload).skipped.unparsable ? 'failed' : 'loaded';
}

export function loadCatalog(app: Request, bandId: string): Promise<Outcome> {
  const reads = pending.get(app.db) ?? new Map<string, Promise<Outcome>>();
  const current = reads.get(bandId);
  if (current) return current;
  const read = readOnce(app, bandId).catch(() => 'failed' as const).finally(() => reads.delete(bandId));
  reads.set(bandId, read);
  pending.set(app.db, reads);
  return read;
}
