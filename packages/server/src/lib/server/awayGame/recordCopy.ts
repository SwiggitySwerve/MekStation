/**
 * Brings this computer's copy of one battle up to date from the door. The
 * store judges every entry; nothing is kept that the game's key did not sign.
 */

import type { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';

import type { AwayGameBook } from './awayGameBook';
import type { IDoorClient, IDoorRefusal } from './doorClient';

export type IRecordStore = Pick<
  DurableMatchStore,
  'adoptMatchRecord' | 'forgetKeptRecord' | 'keptFrom'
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

export interface ICopySource {
  readonly door: IDoorClient;
  readonly store: IRecordStore;
  readonly book: AwayGameBook;
  readonly signer: string;
  readonly keptFrom: string;
}

/**
 * Asks page after page. When the host went back to an earlier point, or the
 * pages do not follow the copy, the copy is taken once more from the start.
 */
export async function copyRecord(
  matchId: string,
  { door, store, book, signer, keptFrom }: ICopySource,
): Promise<CopyStep> {
  let anew = false;
  let differs = false;
  for (;;) {
    const from = book.lastEntry(matchId) + 1;
    const reply = await door.record(matchId, from);
    if (reply.kind === 'refused') return reply;
    const page = reply.value;
    if (page.kind === 'refused')
      // `not-held`: the battle has not begun.
      return {
        kind: 'here',
        finished: false,
        notice: page.reason === 'not-held' ? null : page.message,
      };

    const wentBack = page.lastSequence < from - 1;
    const result =
      wentBack || page.entries.length === 0
        ? null
        : store.adoptMatchRecord({
            header: page.header,
            entries: page.entries,
            expectedSigner: signer,
            keptFrom,
            finished: page.finished,
          });
    if (wentBack || result?.kind === 'refused') {
      if (anew || from === 0 || store.keptFrom(matchId) === null)
        return {
          kind: 'here',
          finished: false,
          notice: result?.kind === 'refused' ? result.message : null,
        };
      anew = true;
      store.forgetKeptRecord(matchId);
      continue;
    }
    if (result?.kind === 'accepted' && result.stateDiffersAt !== null)
      differs = true;
    // A page without entries that says "more" would be asked for ever.
    if (page.more && page.entries.length > 0) continue;
    return {
      kind: 'here',
      finished: page.finished && !page.more,
      notice: differs ? DIFFERS : null,
    };
  }
}
