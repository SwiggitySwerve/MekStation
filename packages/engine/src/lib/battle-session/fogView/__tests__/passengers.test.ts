/** What the other side is told of a unit that rides in another. */
import type { IGameEvent, IGameState } from '@/types/gameplay';

import { GameEventType, GameSide } from '@/types/gameplay';

import type { FogViewFold } from '../fold';

import { fogBattle, newFold } from './fogBattle.test-helpers';

const events = fogBattle();
// Blue finds red-2 first.
const RIDER = 'red-1';
const CARRIER = 'red-2';

const stateOf = (fold: FogViewFold) =>
  fold.current()?.state as unknown as IGameState;
const contactsIn = (fold: FogViewFold) => stateOf(fold).fogView?.contacts ?? {};

/** Blue's fold right after the first event where `holds` is true. */
function blueWhen(holds: (fold: FogViewFold) => boolean): FogViewFold {
  const fold = newFold(GameSide.Player, events[0].gameId);
  for (const event of events) {
    fold.next(event);
    if (fold.current() && holds(fold)) return fold;
  }
  throw new Error('The recorded battle has no such moment');
}

const after = (type: GameEventType, payload: object): IGameEvent =>
  ({ ...events[events.length - 1], type, payload }) as unknown as IGameEvent;

const boards = (carrierId = CARRIER) =>
  after(GameEventType.UnitBoarded, {
    unitId: RIDER,
    carrierId,
    room: 0,
    space: 5,
    turn: 1,
  });

const getsOff = (carrierId = CARRIER) =>
  after(GameEventType.UnitGotOff, {
    unitId: RIDER,
    carrierId,
    position: { q: 12, r: -12 },
    facing: 0,
    turn: 1,
  });

const seen = (fold: FogViewFold, id: string) =>
  contactsIn(fold)[id]?.seen === true;

it('says nothing of a unit that boards and gets off out of sight', () => {
  const fold = blueWhen(() => true);
  expect(contactsIn(fold)).toEqual({});
  expect(fold.next(boards())).toBeNull();
  expect(fold.next(getsOff())).toBeNull();
});

it('shows who rides in a carrier in sight, as far as the carrier is known', () => {
  const fold = blueWhen((at) => seen(at, CARRIER) && !seen(at, RIDER));
  const { detail } = contactsIn(fold)[CARRIER];
  expect(detail).not.toBe('exact');
  const frame = fold.next(boards());
  expect(frame?.events.map(({ payload }) => payload)).toEqual([
    { unitId: RIDER, carrierId: CARRIER, turn: 1 },
    { unitId: RIDER, detail: 'contact', bySight: true },
  ]);
  const { passengers, units } = stateOf(fold);
  expect(units[RIDER]).toBeUndefined();
  // Not the space it takes, which tells its strength.
  expect(Object.keys(passengers?.[RIDER] ?? {}).sort()).toEqual([
    'carrierId',
    'unit',
  ]);
  expect(contactsIn(fold)[RIDER]).toMatchObject({ detail, seen: true });

  // It gets off far away: no mark shows where it was carried to.
  fold.next(getsOff());
  expect(contactsIn(fold)[RIDER]).toMatchObject({ detail, seen: false });
  expect(stateOf(fold).units[RIDER]).toBeUndefined();
});

it('does not tell where a unit boarded out of sight', () => {
  const fold = newFold(GameSide.Player, events[0].gameId);
  const [opening, ...rest] = events;
  fold.next(opening);
  fold.next(boards());
  for (const event of rest) {
    fold.next(event);
    if (seen(fold, CARRIER)) break;
  }
  const { passengers, units } = stateOf(fold);
  const { position, facing } = units[CARRIER];
  expect(passengers?.[RIDER].unit).toMatchObject({ position, facing });
});

const leaves = (unitId: string) =>
  after(GameEventType.UnitRetreated, {
    unitId,
    retreatEdge: 'north',
    turn: 1,
  });

it('says nothing of a carrier that leaves the map out of sight', () => {
  const fold = newFold(GameSide.Player, events[0].gameId);
  fold.next(events[0]);
  fold.next(boards());
  const before = JSON.stringify(fold.current());
  expect(fold.next(leaves(RIDER))).toBeNull();
  expect(fold.next(leaves(CARRIER))).toBeNull();
  expect(JSON.stringify(fold.current())).toBe(before);
});

it('tells of both when a carrier in sight leaves the map', () => {
  const fold = blueWhen((at) => seen(at, CARRIER) && !seen(at, RIDER));
  fold.next(boards());
  for (const unitId of [RIDER, CARRIER]) {
    expect(fold.next(leaves(unitId))?.events).toEqual([
      expect.objectContaining({
        payload: expect.objectContaining({ unitId }) as unknown,
      }),
    ]);
  }
});

it('keeps the mark of a unit that boards out of sight', () => {
  const fold = blueWhen(() => true);
  fold.next(
    after(GameEventType.UnitRevealed, { unitId: RIDER, detail: 'contact' }),
  );
  expect(stateOf(fold).units[RIDER]).toBeDefined();
  expect(fold.next(boards())).toBeNull();
  expect(stateOf(fold).units[RIDER]).toBeDefined();
});
