/**
 * Brings this computer's copy of one battle up to date from the door. The
 * store judges every entry; nothing is kept that the game's key did not sign.
 */

import type { DoorRecordAnswer } from '@/lib/multiplayer/homeDoorGame';
import type { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';
import type {
  IMatchRecordEntry,
  IMatchRecordRefusal,
} from '@/lib/multiplayer/server/matchRecordTypes';

import type { AwayGameBook } from './awayGameBook';
import type { IDoorClient, IDoorRefusal } from './doorClient';

export type IRecordStore = Pick<
  DurableMatchStore,
  'adoptMatchRecord' | 'keptFrom' | 'recheckMatchRecord' | 'replaceKeptRecord'
>;

export type CopyStep =
  /** The door did not answer as it should. */
  | IDoorRefusal
  /** All that may be had now is here. */
  | {
      readonly kind: 'here';
      /** The battle is over and complete. */
      readonly finished: boolean;
      readonly notice: string | null;
    };

const DIFFERS =
  'Your MekStation plays part of this battle differently from the host’s, so the replay may differ.';

/** The battle has not begun, or still runs. That is as it should be. */
const NOT_YET: ReadonlySet<IMatchRecordRefusal['reason']> = new Set([
  'not-held',
  'hidden-information',
]);

export interface ICopySource {
  /** A finished page may be installed only by the join that asked for it. */
  readonly current: () => boolean;
  readonly door: IDoorClient;
  readonly store: IRecordStore;
  readonly book: AwayGameBook;
  readonly signer: string;
  readonly keptFrom: string;
}

type RecordPage = Extract<DoorRecordAnswer, { kind: 'copy' }>;

const here = (finished: boolean, notice: string | null): CopyStep => ({
  kind: 'here',
  finished,
  notice,
});

/** One page of this battle, or why there is none. */
async function askPage(
  matchId: string,
  from: number,
  door: IDoorClient,
): Promise<RecordPage | CopyStep> {
  const reply = await door.record(matchId, from);
  if (reply.kind === 'refused') return reply;
  const page = reply.value;
  if (page.kind === 'refused')
    return here(false, NOT_YET.has(page.reason) ? null : page.message);
  if (page.header.matchId !== matchId)
    return here(false, 'The host sent the record of another battle.');
  // An older host also sends a battle that still runs.
  return page.finished ? page : here(false, null);
}

/** Whether the host's record no longer holds the entry `last`. */
function wentBack(
  page: RecordPage,
  last: Pick<IMatchRecordEntry, 'sequence' | 'digest'>,
): boolean {
  return (
    page.lastSequence < last.sequence ||
    // An older host does not name the digest.
    (page.lastSequence === last.sequence &&
      page.lastDigest !== undefined &&
      page.lastDigest !== last.digest)
  );
}

/**
 * Asks page after page. When the host went back to an earlier point, the
 * pages do not follow the copy or the finished copy is damaged, the whole
 * record is taken once more.
 */
export async function copyRecord(
  matchId: string,
  source: ICopySource,
): Promise<CopyStep> {
  const { door, store, book, signer, keptFrom } = source;
  let differs = false;
  for (;;) {
    const last = book.lastEntry(matchId);
    const page = await askPage(matchId, last.sequence + 1, door);
    if (!source.current()) return here(false, null);
    if (page.kind !== 'copy') return page;

    const other = wentBack(page, last);
    const result =
      other || page.entries.length === 0
        ? null
        : store.adoptMatchRecord({
            header: page.header,
            entries: page.entries,
            expectedSigner: signer,
            keptFrom,
            finished: page.finished,
          });
    if (
      other ||
      result?.kind === 'refused' ||
      (!page.more && store.recheckMatchRecord(matchId))
    )
      return store.keptFrom(matchId) === null
        ? here(false, result?.kind === 'refused' ? result.message : null)
        : takeAnew(matchId, source);
    if (result?.kind === 'accepted' && result.stateDiffersAt !== null)
      differs = true;
    // A page without entries that says "more" would be asked for ever.
    if (page.more && page.entries.length > 0) continue;
    return here(!page.more, differs ? DIFFERS : null);
  }
}

/** Fetches the whole record, and only then puts it in place of the copy. */
async function takeAnew(
  matchId: string,
  { current, door, store, signer, keptFrom }: ICopySource,
): Promise<CopyStep> {
  const entries: IMatchRecordEntry[] = [];
  for (;;) {
    const page = await askPage(matchId, entries.length, door);
    if (!current()) return here(false, null);
    if (page.kind !== 'copy') return page;
    entries.push(...page.entries);
    if (page.more && page.entries.length > 0) continue;
    const last = entries.at(-1);
    // The host went back between two pages: the next round asks again.
    if (page.more || !last || wentBack(page, last)) return here(false, null);
    const result = store.replaceKeptRecord({
      header: page.header,
      entries,
      expectedSigner: signer,
      keptFrom,
      finished: page.finished,
    });
    return result.kind === 'refused'
      ? here(false, result.message)
      : here(true, result.stateDiffersAt === null ? null : DIFFERS);
  }
}
