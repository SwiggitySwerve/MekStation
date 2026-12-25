/** Who learns of a hidden minefield that one side has found. */
import type {
  IGameEvent,
  IMinefieldChangedPayload,
  IRepresentedMinefieldState,
} from '@/types/gameplay';
import type { FogAudience } from '@/types/gameplay/FogView';

import { GameEventType, GameSide } from '@/types/gameplay';
import { minefieldAfterDetonation } from '@/utils/gameplay/minefields/mineState';

import { shownEvent } from '../fogView/shownEvents';
import { minefieldEventFor, minefieldFor } from '../hiddenMinefields';

const { Player, Opponent, Third } = GameSide;
const SIDES = [Player, Opponent, Third];
const FIELD: IRepresentedMinefieldState = {
  type: 'conventional',
  damagePerLeg: 0,
  density: 10,
  hidden: true,
};
const foundBy = (...detectedBySides: GameSide[]) => ({
  ...FIELD,
  detectedBySides,
});

const change = (payload: IMinefieldChangedPayload) =>
  ({ type: GameEventType.MinefieldChanged, payload }) as IGameEvent;
const find = (side: GameSide, before: IRepresentedMinefieldState = FIELD) =>
  change({
    operation: 'detect',
    hex: { q: 1, r: 2 },
    minefield: before,
    detectingSide: side,
    reason: 'detection',
  });
const told = (event: IGameEvent, audience: FogAudience) =>
  minefieldEventFor(event, { audience, sides: SIDES })?.payload;

describe('a minefield one side has found', () => {
  it('is known to that side alone, which does not learn who else found it', () => {
    const field = foundBy(Player, Third);
    const known = (audience: FogAudience) =>
      minefieldFor(field, { audience, sides: SIDES });
    expect(known(Player)).toEqual(foundBy(Player));
    expect(known(Third)).toEqual(foundBy(Third));
    expect(known(Opponent)).toBeUndefined();
    expect(known('watcher')).toBeUndefined();
  });

  it('is known to watchers once every side has found it', () => {
    expect(
      minefieldFor(foundBy(...SIDES), { audience: 'watcher', sides: SIDES }),
    ).toEqual({ ...FIELD, hidden: false, revealed: true });
  });

  it('is told of to the side that finds it and to nobody else', () => {
    expect(told(find(Player), Player)).toMatchObject({
      operation: 'detect',
      hex: { q: 1, r: 2 },
      minefield: FIELD,
      detectingSide: Player,
    });
    for (const other of [Opponent, Third, 'watcher'] as const)
      expect(told(find(Player), other)).toBeUndefined();
  });

  it('does not tell a finder that another side was first', () => {
    const second = find(Player, foundBy(Opponent));
    expect(JSON.stringify(told(second, Player))).not.toContain(Opponent);
    expect(told(second, Opponent)).toBeUndefined();
  });

  it('is known at a computer that holds its finder among other sides', () => {
    const reader = { audience: [Player, Third], sides: SIDES };
    expect(minefieldFor(foundBy(Opponent, Third), reader)).toEqual(
      foundBy(Third),
    );
    expect(minefieldFor(foundBy(Opponent), reader)).toBeUndefined();
    expect(minefieldEventFor(find(Third), reader)).toBeDefined();
    expect(minefieldEventFor(find(Opponent), reader)).toBeUndefined();
  });

  it('is told of to watchers by the last side that finds it', () => {
    expect(told(find(Third, foundBy(Player, Opponent)), 'watcher')).toEqual({
      operation: 'set',
      hex: { q: 1, r: 2 },
      minefield: { ...FIELD, hidden: false, revealed: true },
      reason: 'detection',
    });
  });

  it('is told of to everybody when it goes off, without who had found it', () => {
    const wentOff = change({
      operation: 'set',
      hex: { q: 1, r: 2 },
      minefield: { ...foundBy(Player), hidden: false, revealed: true },
      reason: 'movement_detonation',
    });
    const open = { ...FIELD, hidden: false, revealed: true };
    for (const audience of [Player, Opponent, Third, 'watcher'] as const)
      expect(told(wentOff, audience)).toMatchObject({ minefield: open });
    expect(JSON.stringify(told(wentOff, Opponent))).not.toContain('detected');
  });

  it('replays an older find, which everybody was told of, as it was', () => {
    const public_ = change({
      operation: 'set',
      hex: { q: 1, r: 2 },
      minefield: { ...FIELD, hidden: false, revealed: true },
      reason: 'detection',
    });
    for (const audience of [...SIDES, 'watcher'] as const)
      expect(minefieldEventFor(public_, { audience, sides: SIDES })).toBe(
        public_,
      );
  });

  it.each(['remove', 'set'] as const)(
    'is told of to its finders alone when a shell clears it (%s)',
    (operation) => {
      const cleared = change({
        operation,
        hex: { q: 1, r: 2 },
        minefield: foundBy(Player),
        reason: 'clearing',
      });
      expect(told(cleared, Player)).toMatchObject({ operation });
      for (const other of [Opponent, Third, 'watcher'] as const)
        expect(told(cleared, other)).toBeUndefined();
    },
  );

  it('leaves the map of the finder when an enemy uses it up', () => {
    const before = foundBy(Player);
    const usedUp = (minefield: IRepresentedMinefieldState) =>
      change(
        minefieldAfterDetonation({
          unitId: 'enemy-out-of-sight',
          coord: { q: 1, r: 2 },
          minefield,
          d6Roller: () => 6,
        })!,
      );
    const unseen = {
      audience: Player,
      sides: SIDES,
      owns: () => false,
      sees: () => false,
      saw: () => false,
      detail: () => null,
      seesHex: () => false,
    };
    for (const field of [
      { ...before, type: 'emp' as const },
      { ...before, type: 'vibrabomb' as const, density: 5 },
    ])
      expect(shownEvent(usedUp(field), unseen)?.payload).toMatchObject({
        operation: 'remove',
        hex: { q: 1, r: 2 },
      });
  });
});
