/** @spec openspec/specs/game-session-management/spec.md */
import { DEFAULT_COMPONENT_DAMAGE as simulationDefault } from '@/simulation/runner/SimulationRunnerConstants';

import {
  buildDefaultComponentDamageState,
  DEFAULT_COMPONENT_DAMAGE,
} from '../componentDamage';
import { buildDefaultComponentDamageState as attackDefault } from '../gameSessionAttackResolutionHelpers';
import { DEFAULT_COMPONENT_DAMAGE as sessionDefault } from '../gameState/initialization';

it('keeps the session and attack exports and independent simulation defaults', () => {
  expect(sessionDefault).toBe(DEFAULT_COMPONENT_DAMAGE);
  expect(attackDefault).toBe(buildDefaultComponentDamageState);
  const states = [
    sessionDefault,
    simulationDefault,
    attackDefault(),
    attackDefault(),
  ];
  expect(new Set(states).size).toBe(states.length);
  for (const state of states) {
    expect(state).toStrictEqual(sessionDefault);
    expect(state).toMatchObject({
      superCooledMyomerHits: 0,
      emergencyCoolantSystemDamaged: false,
      playtestAutocannonFirstCrits: [],
      breachedLocations: [],
    });
  }
  for (const key of [
    'actuators',
    'weaponsDestroyed',
    'playtestAutocannonFirstCrits',
    'breachedLocations',
  ] as const) {
    expect(new Set(states.map((state) => state[key])).size).toBe(states.length);
  }
});
