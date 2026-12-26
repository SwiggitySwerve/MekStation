/** MegaMek 48fcb2f64a1b, MovePathHandler.java:3954-4010. */
import type { IGameEvent, IHexCoordinate } from '@/types/gameplay';

import { GameEventType, MovementType, TerrainType } from '@/types/gameplay';

import { externalHeatTaken } from '../damage/targetHeat';
import { fireCrossingHeat, firesEntered } from '../fireCrossing';
import { createHexGrid } from '../hexGrid';
import { terrainStringFromFeatures } from '../terrainEncoding';

const ME = { id: 'me', armor: { head: 9 } };
const SHEDS_HEAT = {
  ...ME,
  armorTypeByLocation: { head: 'Heat-Dissipating' },
};

const row = (length: number): IHexCoordinate[] =>
  Array.from({ length }, (_, r) => ({ q: 0, r }));

/** A board whose hexes 0,`r` burn. */
function board(burning: readonly number[], justLit?: true) {
  const grid = createHexGrid({ radius: 5 });
  for (const r of burning)
    grid.hexes.set(`0,${r}`, {
      ...grid.hexes.get(`0,${r}`)!,
      terrain: terrainStringFromFeatures([
        { type: TerrainType.LightWoods, level: 1 },
        { type: TerrainType.Fire, level: 1, ...(justLit && { justLit }) },
      ]),
    });
  return grid;
}

const event = (type: GameEventType, payload: object) =>
  ({ type, payload: { unitId: 'me', ...payload } }) as unknown as IGameEvent;

const walked = (path: readonly IHexCoordinate[], movementType: MovementType) =>
  event(GameEventType.MovementDeclared, { path, movementType });

it('heats by 2 for each burning hex walked out of, not the last one', () => {
  const walk = [walked(row(4), MovementType.Walk)];
  expect(fireCrossingHeat(walk, ME, board([1, 2, 3]))).toBe(4);
  expect(firesEntered(walk, 'me', board([0, 1, 3]))).toBe(2);
  expect(fireCrossingHeat(walk, { ...ME, id: 'other' }, board([1, 2]))).toBe(0);
});

it('lets a jump leave only the hex it started in', () => {
  const jump = [walked(row(4), MovementType.Jump)];
  expect(fireCrossingHeat(jump, ME, board([0, 1, 2]))).toBe(2);
  expect(firesEntered(jump, 'me', board([0, 1, 2, 3]))).toBe(0);
});

it('does not heat an aircraft that flies over', () => {
  const flown = [
    event(GameEventType.MovementDeclared, {
      path: row(4),
      movementType: MovementType.Run,
      flight: { velocity: 3, altitude: 2 },
    }),
  ];
  expect(fireCrossingHeat(flown, ME, board([0, 1, 2]))).toBe(0);
  expect(firesEntered(flown, 'me', board([0, 1, 2, 3]))).toBe(0);
});

it('counts only the hexes of a move that ended early', () => {
  const fell = [
    walked(row(4), MovementType.Run),
    event(GameEventType.MovementInterrupted, { path: row(2) }),
  ];
  expect(fireCrossingHeat(fell, ME, board([0, 1, 2]))).toBe(2);
});

it('does not heat for a fire lit after the move', () => {
  const walk = [walked(row(3), MovementType.Walk)];
  expect(fireCrossingHeat(walk, ME, board([1], true))).toBe(0);
});

it('counts towards the limit of outside heat', () => {
  expect(externalHeatTaken({ pendingExternalHeat: 9 }, 5, 4)).toBe(10);
  expect(externalHeatTaken({}, 0, 4)).toBe(4);
});

it("halves each hex's heat for armor that sheds heat", () => {
  const walk = [walked(row(4), MovementType.Walk)];
  expect(fireCrossingHeat(walk, SHEDS_HEAT, board([1, 2]))).toBe(2);
});
