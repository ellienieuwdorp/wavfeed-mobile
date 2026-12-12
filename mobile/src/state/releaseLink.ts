/** Opening and sharing resolve an id-only Release without fetching its HTML (ADR-0030). */
import type { ReleaseKey } from '@/domain/endpoints';

import type { AppState } from './appState';

export async function releaseLink(app: Pick<AppState, 'session' | 'putRaw'>, url: string, key: ReleaseKey): Promise<string> {
  const answer = await app.session.resolveReleaseLink(url, key, { press: true, putRaw: app.putRaw });
  if (answer.kind !== 'ok' || typeof answer.value !== 'string') throw new Error('release link unavailable');
  return answer.value;
}
