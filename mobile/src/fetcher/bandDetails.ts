/** A catalog press and the Sweep share one persisted cooldown, checked when the request wins the queue (ADR-0017, ADR-0031). */
import type { BandcampSession, BandDetails } from '../bandcamp/session';
import type { BandcampAnswer } from '../bandcamp/wire';
import { backedOff, booked } from './backoff';
import type { GatherSink } from './sink';

type Session = Pick<BandcampSession, 'fetchBandDetails'>;
type Sink = Pick<GatherSink, 'readBackoff' | 'writeBackoff'>;
const settling = new WeakMap<Session, Promise<void>>();

/** Null means no answer to book or mark swept. Only a dispatched read can hold up the next check. */
export function readBandDetails(
  session: Session,
  sink: Sink,
  bandId: number,
  now: () => number,
  request: { press?: boolean; signal?: AbortSignal },
): Promise<BandcampAnswer<BandDetails> | null> {
  const family = 'band_details';
  let blocked = false;
  const beforeSend = async () => {
    await settling.get(session);
    blocked = backedOff(await sink.readBackoff(family), now());
    if (blocked) return null;
    return () => { settling.set(session, result.then(() => undefined, () => undefined)); };
  };
  const result = session.fetchBandDetails(bandId, { ...request, beforeSend }).then(async (answer) => {
    if (blocked || (answer.kind === 'unreachable' && request.signal?.aborted === true)) return null;
    return booked({ sink, now }, family, answer);
  });
  return result;
}
