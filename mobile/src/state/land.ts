/**
 * How a response outside a gather turn enters the store: verbatim into raw_documents, then folded (ADR-0004). `putRaw`
 * answers after the fold; `putRawFoldLater` answers once the document is stored, for the player, which reads its release
 * page off the Raw Document (ADR-0015). A fold is followed by `invalidate` unless it was a crumb extract's, and a failed
 * one is reported as `fold_failed` by `foldReported`, which the gather sink's fold goes through too.
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import type { BandcampDocument } from '@/bandcamp/wire';
import { CRUMBS_PAGE_ENDPOINT } from '@/bandcamp/wire';
import { fold, type FoldSummary } from '@/store/projection';
import { insertRawDocument } from '@/store/rawDocuments';
import { reportCode } from '@/tally/errors';

export type LandDeps = { readonly db: SQLiteDatabase; readonly invalidate: () => void };

/** Folds everything past the cursors; a failure is reported as `fold_failed` and rethrown. */
export async function foldReported(db: SQLiteDatabase): Promise<FoldSummary> {
  try {
    return await fold(db);
  } catch (error) {
    console.warn('fold failed:', error instanceof Error ? error.message : String(error));
    reportCode('fold_failed', error);
    throw error;
  }
}

function shown(deps: LandDeps, doc: BandcampDocument): void {
  if (doc.endpoint !== CRUMBS_PAGE_ENDPOINT) deps.invalidate();
}

export async function putRaw(deps: LandDeps, doc: BandcampDocument): Promise<{ deduped: boolean }> {
  const { deduped } = await insertRawDocument(deps.db, doc);
  if (!deduped) {
    await fold(deps.db);
    shown(deps, doc);
  }
  return { deduped };
}

/**
 * The fold after it takes the turn's backlog too and may wait out the busy timeout, so nothing awaits it; it may overlap
 * a turn's fold, as each stretch lists inside its own write lock (`foldStretches`). Screens follow it, folded or failed.
 */
export async function putRawFoldLater(deps: LandDeps, doc: BandcampDocument): Promise<{ deduped: boolean }> {
  const { deduped } = await insertRawDocument(deps.db, doc);
  if (!deduped) {
    void foldReported(deps.db)
      .catch(() => undefined)
      .then(() => shown(deps, doc));
  }
  return { deduped };
}
