/** What the other side is told of a unit that goes through a tunnel. */
import type { IGameEvent, IGameState } from '@/types/gameplay';

import { GameEventType, GameSide } from '@/types/gameplay';

import type { FogViewFold } from '../fold';

import { fogBattle, newFold } from './fogBattle.test-helpers';

const events = fogBattle();
const MOLE = 'red-2';

const stateOf = (fold: FogViewFold) =>
  fold.current()?.state as unknown as IGameState;
const contactIn = (fold: FogViewFold) =>
  stateOf(fold).fogView?.contacts?.[MOLE];
const after = (type: GameEventType, payload: object): IGameEvent =>
  ({ ...events[events.length - 1], type, payload }) as unknown as IGameEvent;

/** A side's fold right after the first event where `holds` is true. */
function foldWhen(
  side: GameSide,
  holds: (fold: FogViewFold) => boolean,
): FogViewFold {
  const fold = newFold(side, events[0]!.gameId);
  for (const event of events) {
    fold.next(event);
    if (fold.current() && holds(fold)) return fold;
  }
  throw new Error('The recorded battle has no such moment');
}

const goesIn = after(GameEventType.UnitWentBelow, {
  unitId: MOLE,
  tunnelId: 'north',
  entrance: { q: 0, r: 0 },
});
const choosesExit = after(GameEventType.TunnelExitChosen, {
  unitId: MOLE,
  exit: { q: 0, r: 9 },
  due: 3,
});
const comesUp = after(GameEventType.UnitCameUp, {
  unitId: MOLE,
  position: { q: 12, r: -12 },
  facing: 0,
  turn: 3,
});

it('says nothing of a unit that goes in and comes up out of sight', () => {
  const fold = foldWhen(GameSide.Player, () => true);
  expect(contactIn(fold)).toBeUndefined();
  expect(fold.next(goesIn)).toBeNull();
  expect(fold.next(choosesExit)).toBeNull();
  expect(fold.next(comesUp)).toBeNull();
  expect(stateOf(fold)).not.toHaveProperty('below');
});

it('tells who saw it go in where, and neither the exit nor the time', () => {
  const fold = foldWhen(GameSide.Player, (at) => contactIn(at)?.seen === true);
  const told = fold
    .next(goesIn)
    ?.events.find(({ type }) => type === GameEventType.UnitWentBelow);
  expect(told?.payload).toEqual({
    unitId: MOLE,
    tunnelId: 'north',
    entrance: { q: 0, r: 0 },
  });
  expect(fold.next(choosesExit)).toBeNull();
  expect(contactIn(fold)).toMatchObject({ seen: false });
  expect(JSON.stringify(stateOf(fold))).not.toContain('"due"');
});

it('keeps the mark of a unit lost from sight when it goes in', () => {
  const fold = foldWhen(
    GameSide.Player,
    (at) => contactIn(at)?.seen === false && !!contactIn(at)?.lastKnown,
  );
  const mark = stateOf(fold).units[MOLE];
  expect(mark).toBeDefined();
  expect(fold.next(goesIn)).toBeNull();
  expect(stateOf(fold).units[MOLE]).toEqual(mark);
});

it('tells its own side everything', () => {
  const fold = foldWhen(GameSide.Opponent, () => true);
  for (const event of [goesIn, choosesExit])
    expect(
      fold.next(event)?.events.map(({ payload }) => payload),
    ).toContainEqual(event.payload);
  expect(stateOf(fold).below?.[MOLE]).toMatchObject({
    comesUp: { exit: { q: 0, r: 9 }, due: 3 },
  });
});
