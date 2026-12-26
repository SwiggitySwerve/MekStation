import type { IGmRewindPoint } from '@/lib/multiplayer/server/history/GmCombatRewindResult';
import type { ILearnedSecret } from '@/types/gameplay/FogRewind';

import { GamePhase, GameSide } from '@/types/gameplay';

import { learnedLines, pointBeforeSecrets } from '../gmRewindLearnedPhrasing';

const NAMES: Readonly<Record<string, string>> = {
  a: 'Atlas',
  b: 'Locust 1',
  c: 'Locust 2',
};
const named = (id: string) => NAMES[id]!;
const given = (sequence: number) => ({
  sequence,
  turn: 2,
  phase: GamePhase.Movement,
});
const point = (revision: number): IGmRewindPoint => ({
  revision,
  orderFirstRevision: revision,
  turn: 1,
  phase: GamePhase.Movement,
});
const side = (secrets: readonly ILearnedSecret[]) => [
  { side: GameSide.Player, units: [], secrets },
];

it('tells units found, known better and seen again apart', () => {
  expect(
    learnedLines(
      {
        side: GameSide.Player,
        units: [
          { unitId: 'b', then: null, now: 'contact' },
          { unitId: 'a', then: 'contact', now: 'exact' },
          { unitId: 'c', then: null, now: 'exact' },
          { unitId: 'a', then: 'exact', now: 'exact' },
        ],
        secrets: [],
      },
      named,
    ),
  ).toEqual([
    'Found 2 units: Locust 1 and Locust 2.',
    'Learned more about 1 unit: Atlas.',
    'Saw 1 unit again: Atlas.',
  ]);
});

it('says each secret once, with its hex', () => {
  const hex = { q: 3, r: -2 };
  const shell = { kind: 'artillery', unitId: 'a', hex } as const;
  expect(
    learnedLines(
      side([
        shell,
        { ...shell, given: given(4) },
        { kind: 'order', unitId: 'b' },
        { kind: 'charges', unitId: 'c', hex },
        { kind: 'arrival', unitId: 'c', hex },
        { kind: 'minefield', hex },
      ])[0]!,
      named,
    ),
  ).toEqual([
    'Knows where the artillery of Atlas lands: hex 3, -2.',
    'Knows an order of Locust 1.',
    'Knows where Locust 2 set charges: hex 3, -2.',
    'Knows where Locust 2 arrives: hex 3, -2.',
    'Knows of a minefield: hex 3, -2.',
  ]);
});

describe('the point before the orders that were shown', () => {
  const POINTS = [2, 5, 9].map(point);

  it('is the newest one at which the oldest of them was not given yet', () => {
    // Revision 5 ends with event 4, so the order numbered 5 comes after it.
    const at = (...sequences: number[]) =>
      pointBeforeSecrets(
        side(
          sequences.map((sequence) => ({
            kind: 'order',
            unitId: 'a',
            given: given(sequence),
          })),
        ),
        POINTS,
      );
    expect(at(8, 5)).toEqual({ kind: 'point', revision: 5 });
    expect(at(8, 4)).toEqual({ kind: 'point', revision: 2 });
    expect(at(1)).toEqual({ kind: 'too-early' });
  });

  it('is not offered for what lay there from the start', () => {
    expect(pointBeforeSecrets(side([{ kind: 'minefield' }]), POINTS)).toEqual({
      kind: 'none',
    });
  });
});
