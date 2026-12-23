import {
  GameEventType,
  MovementType,
  PSRTrigger,
  type IDamageAppliedPayload,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { UnitType } from '@/types/unit';

import { DEFAULT_COMPONENT_DAMAGE } from '../SimulationRunnerConstants';
import { createMinimalGrid } from '../SimulationRunnerSupport';
import {
  setTerrain,
  runScriptedMove,
  psrPayloads,
  expectSingleMovementInvalid,
} from './movementPhase.behavior.test-helpers';

it('does not let Partial Wing create jump capability without base jump MP', () => {
  const target = { q: 1, r: 0 };
  const { next, events } = runScriptedMove(
    createMinimalGrid(3),
    target,
    { partialWingJumpBonus: 2 },
    {
      movementType: MovementType.Jump,
      capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
    },
  );

  expectSingleMovementInvalid(events, 'JumpUnavailable');
  expect(next.units['player-1'].position).toEqual({ q: 0, r: 0 });
});

it('applies jump-jet critical damage before runner jump validation', () => {
  const componentDamage = {
    ...DEFAULT_COMPONENT_DAMAGE,
    jumpJetsDestroyed: 1,
  };
  const capability = { walkMP: 4, runMP: 6, jumpMP: 4 };
  const blocked = runScriptedMove(
    createMinimalGrid(5),
    { q: 4, r: 0 },
    { componentDamage },
    { movementType: MovementType.Jump, capability },
  );
  const allowed = runScriptedMove(
    createMinimalGrid(5),
    { q: 3, r: 0 },
    { componentDamage },
    { movementType: MovementType.Jump, capability },
  );

  expectSingleMovementInvalid(blocked.events, 'InsufficientMP');
  expect(blocked.next.units['player-1'].position).toEqual({ q: 0, r: 0 });
  expect(allowed.next.units['player-1'].position).toEqual({ q: 3, r: 0 });
  expect(
    allowed.events.find(
      (event) => event.type === GameEventType.MovementDeclared,
    )?.payload,
  ).toMatchObject({
    unitId: 'player-1',
    mpUsed: 3,
    heatGenerated: 3,
  });
});

it('does not let Partial Wing recreate jump capability after jump-jet crits destroy all base jump MP', () => {
  const { next, events } = runScriptedMove(
    createMinimalGrid(3),
    { q: 1, r: 0 },
    {
      partialWingJumpBonus: 2,
      componentDamage: {
        ...DEFAULT_COMPONENT_DAMAGE,
        jumpJetsDestroyed: 3,
      },
    },
    {
      movementType: MovementType.Jump,
      capability: { walkMP: 4, runMP: 6, jumpMP: 3 },
    },
  );

  expectSingleMovementInvalid(events, 'JumpUnavailable');
  expect(next.units['player-1'].position).toEqual({ q: 0, r: 0 });
});

it('marks BattleMechs stuck immediately when they jump into swamp', () => {
  const target = { q: 1, r: 0 };
  const grid = setTerrain(createMinimalGrid(3), target, TerrainType.Swamp);

  const { next, events } = runScriptedMove(
    grid,
    target,
    {
      unitType: UnitType.BATTLEMECH,
    },
    {
      movementType: MovementType.Jump,
      capability: { walkMP: 4, runMP: 6, jumpMP: 4 },
    },
  );

  expect(next.units['player-1']).toMatchObject({
    position: target,
    isStuck: true,
    pendingPSRs: [],
  });
  expect(events).toContainEqual(
    expect.objectContaining({
      type: GameEventType.UnitStuck,
      payload: expect.objectContaining({
        unitId: 'player-1',
        reasonCode: PSRTrigger.SwampBogDown,
      }),
    }),
  );
  expect(
    events.some((event) => event.type === GameEventType.PSRTriggered),
  ).toBe(false);
});

it('applies represented minefield marker damage and PSR evidence on BattleMech entry', () => {
  const target = { q: 1, r: 0 };
  const grid = setTerrain(createMinimalGrid(3), target, TerrainType.Mines);

  const { next, events } = runScriptedMove(grid, target);
  const damagePayloads = events
    .filter((event) => event.type === GameEventType.DamageApplied)
    .map((event) => event.payload as IDamageAppliedPayload);
  const payloads = psrPayloads(events);

  expect(next.units['player-1']).toMatchObject({
    position: target,
    damageThisPhase: 20,
    armor: {
      left_leg: 11,
      right_leg: 11,
    },
  });
  expect(next.units['player-1'].pendingPSRs).toContainEqual(
    expect.objectContaining({
      reasonCode: PSRTrigger.PhaseDamage20Plus,
    }),
  );
  expect(events).toContainEqual(
    expect.objectContaining({
      type: GameEventType.MovementDeclared,
      payload: expect.objectContaining({
        unitId: 'player-1',
        to: target,
        mpUsed: 1,
      }),
    }),
  );
  expect(damagePayloads).toEqual([
    expect.objectContaining({
      unitId: 'player-1',
      location: 'left_leg',
      damage: 10,
      armorRemaining: 11,
      structureRemaining: 14,
    }),
    expect.objectContaining({
      unitId: 'player-1',
      location: 'right_leg',
      damage: 10,
      armorRemaining: 11,
      structureRemaining: 14,
    }),
  ]);
  expect(payloads).toContainEqual(
    expect.objectContaining({
      unitId: 'player-1',
      reasonCode: PSRTrigger.PhaseDamage20Plus,
      triggerSource: PSRTrigger.PhaseDamage20Plus,
    }),
  );
});
