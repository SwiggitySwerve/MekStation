/**
 * What the game master of a battle with hidden information reads before going
 * back: what the players of a side learned since the point. The battle forgets
 * it, the players do not.
 */

import type { IGmRewindPoint } from '@/lib/multiplayer/server/history/GmCombatRewindResult';
import type {
  ILearnedSecret,
  ILearnedUnit,
  ISideLearned,
} from '@/types/gameplay/FogRewind';

import { plural } from '@/utils/formatting/plural';

type UnitName = (unitId: string) => string;

const LIST = new Intl.ListFormat('en', { type: 'conjunction' });

/** What a side now knows of a secret order or a minefield. */
function secretLine(
  { kind, unitId, hex }: ILearnedSecret,
  unitName: UnitName,
): string {
  const who = unitId === undefined ? 'a unit' : unitName(unitId);
  const at = hex ? `: hex ${hex.q}, ${hex.r}` : '';
  switch (kind) {
    case 'order':
      return `Knows an order of ${who}${at}.`;
    case 'artillery':
      return `Knows where the artillery of ${who} lands${at}.`;
    case 'charges':
      return `Knows where ${who} set charges${at}.`;
    case 'arrival':
      return `Knows where ${who} arrives${at}.`;
    case 'minefield':
      return `Knows of a minefield${at}.`;
  }
}

/** One line for each kind of finding, then one for each secret. */
export function learnedLines(
  { units, secrets }: ISideLearned,
  unitName: UnitName,
): readonly string[] {
  const line = (
    of: readonly ILearnedUnit[],
    words: (count: string) => string,
  ): readonly string[] =>
    of.length === 0
      ? []
      : [
          `${words(plural(of.length, 'unit'))}: ${LIST.format(of.map(({ unitId }) => unitName(unitId)))}.`,
        ];
  const lines = [
    ...line(
      units.filter(({ then }) => then === null),
      (count) => `Found ${count}`,
    ),
    ...line(
      units.filter(({ then, now }) => then !== null && then !== now),
      (count) => `Learned more about ${count}`,
    ),
    ...line(
      units.filter(({ then, now }) => then === now),
      (count) => `Saw ${count} again`,
    ),
    ...secrets.map((secret) => secretLine(secret, unitName)),
  ];
  // Several weapons fired at one hex are one secret to the reader.
  return Array.from(new Set(lines));
}

/** Where a battle can go back to so that the secrets shown since are undone. */
export type BeforeSecrets =
  /** No order that was shown stands at the point. */
  | { readonly kind: 'none' }
  /** The newest point at which none of them was given. */
  | { readonly kind: 'point'; readonly revision: number }
  /** The battle cannot go back that far. */
  | { readonly kind: 'too-early' };

export function pointBeforeSecrets(
  learned: readonly ISideLearned[],
  points: readonly IGmRewindPoint[],
): BeforeSecrets {
  const given = learned.flatMap(({ secrets }) =>
    secrets.flatMap((secret) => (secret.given ? [secret.given.sequence] : [])),
  );
  if (given.length === 0) return { kind: 'none' };
  const oldest = Math.min(...given);
  // Revision N ends with the event numbered N - 1.
  const revision = Math.max(
    ...points.map((point) => point.revision).filter((at) => at <= oldest),
  );
  return Number.isFinite(revision)
    ? { kind: 'point', revision }
    : { kind: 'too-early' };
}
