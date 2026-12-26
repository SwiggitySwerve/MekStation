import type { IUnitGameState } from '@/types/gameplay';

import { GameSide } from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { plannedLineOfSight } from '../ai/AILineOfSight';
import { projectAIUnit } from '../ai/AIUnitProjection';
import {
  createMinimalGrid,
  createMinimalUnitState,
} from '../runner/SimulationRunnerSupport';

const HILL = { q: 2, r: 0 };
const BEHIND = { q: 3, r: 0 };

function hillGrid() {
  const grid = createMinimalGrid(4);
  const key = coordToKey(HILL);
  const hexes = new Map(grid.hexes);
  hexes.set(key, { ...hexes.get(key)!, elevation: 1 });
  return { ...grid, hexes };
}

function planner(id: string, q: number, facts: Partial<IUnitGameState>) {
  const state = createMinimalUnitState(id, GameSide.Player, { q, r: 0 });
  return projectAIUnit({ ...state, ...facts }, [], 4, {});
}

const tank = { unitType: UnitType.VEHICLE, motionType: 'Tracked' };
const mech = { unitType: UnitType.BATTLEMECH, tonnage: 50 };

it.each([
  ['a tank moving behind it', tank, false],
  ['a Mech moving behind it', mech, true],
  ['a fallen Mech that stands up behind it', { ...mech, prone: true }, true],
])('the computer plans a low hill for %s', (_name, mover, seen) => {
  // From a tank's height the hill hides whatever is no taller than a tank.
  const enemy = planner('enemy', 0, tank);
  const unit = planner('mover', 4, mover);
  expect(plannedLineOfSight(enemy, unit, hillGrid(), BEHIND).hasLOS).toBe(seen);
});

it('a fallen Mech that stays behind a low hill is hidden from a tank', () => {
  const enemy = planner('enemy', 0, tank);
  const fallen = planner('fallen', BEHIND.q, { ...mech, prone: true });
  expect(plannedLineOfSight(enemy, fallen, hillGrid()).hasLOS).toBe(false);
});
