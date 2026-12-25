/**
 * Which part of a match record may leave this device. Hidden parts cannot be
 * locked yet, so while the battle runs a record that hides anything stays
 * where it is. Once it is over nothing is left to protect.
 */

import type {
  IMatchRecordEntry,
  IMatchRecordRefusal,
} from '@/lib/multiplayer/server/matchRecordTypes';
import type {
  IGameCreatedPayload,
  IGameState,
} from '@/types/gameplay/GameSessionInterfaces';

import { isUnknownMinefield } from '@/lib/battle-session/hiddenMinefields';
import { filterSealedChoices } from '@/lib/battle-session/sealedChoices';
import { GameEventType } from '@/types/gameplay/GameSessionCoreTypes';
import { itemAt } from '@/utils/indexed';

export const refused = (
  reason: IMatchRecordRefusal['reason'],
  sequence: number | null,
  message: string,
): IMatchRecordRefusal => ({ kind: 'refused', reason, sequence, message });

const NOT_YET =
  'A record with hidden information is not passed between devices before the battle is over.';
export const fogRefused = (): IMatchRecordRefusal =>
  refused(
    'hidden-information',
    null,
    `This match is played with fog of war. ${NOT_YET}`,
  );

const NOBODY: ReadonlySet<string> = new Set();

/** What the openness rules read of an entry. */
type IOpennessEntry = Pick<IMatchRecordEntry, 'sequence' | 'event'>;

/** The first order in `entries` that its side has not shown yet. */
function firstSealedChoice(entries: readonly IOpennessEntry[]): number | null {
  const open = filterSealedChoices(
    { events: entries.map(({ event }) => event) },
    NOBODY,
  );
  if (open.length === entries.length) return null;
  const at = entries.findIndex(({ event }, index) => open[index] !== event);
  return itemAt(entries, at).sequence;
}

/**
 * The entries before the first one that is still sealed. An order shown only
 * after that point is sealed again without it, so the end moves until none is.
 */
export function openEntries(
  entries: readonly IMatchRecordEntry[],
): readonly IMatchRecordEntry[] {
  let open = entries;
  for (
    let sealed = firstSealedChoice(open);
    sealed !== null;
    sealed = firstSealedChoice(open)
  )
    open = open.slice(0, sealed);
  return open;
}

/**
 * Why a player's device may not have these entries: they, or the digest of a
 * state, would tell it something its player has not been shown. `state` is the
 * one after the last entry. A `finished` battle hides nothing any more, even if
 * the entry that ends it is still to come. Which device gets what, and when, is
 * for the locked parts of docs/SHARED-GAMES-DESIGN.md to settle.
 */
export function hiddenInformation(
  entries: readonly IOpennessEntry[],
  state: IGameState | null | undefined,
  finished = false,
): IMatchRecordRefusal | null {
  if (finished) return null;
  const opening = entries.find(
    ({ event }) => event.type === GameEventType.GameCreated,
  )?.event.payload as IGameCreatedPayload | undefined;
  if (opening?.config.fogOfWar === true) return fogRefused();
  const sealed = firstSealedChoice(entries);
  if (sealed !== null)
    return refused(
      'hidden-information',
      sealed,
      `Entry ${sealed} holds an order that has not been shown yet. ${NOT_YET}`,
    );
  if (entries.length === 0) return null;
  if (!state)
    return refused(
      'hidden-information',
      null,
      `This build cannot play the record, so it cannot tell whether it hides anything. ${NOT_YET}`,
    );
  return Object.values(state.minefields ?? {}).some(
    (mines) => isUnknownMinefield(mines) && !mines.detonated,
  )
    ? refused(
        'hidden-information',
        null,
        `This match has hidden minefields. ${NOT_YET}`,
      )
    : null;
}
