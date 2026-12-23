import { ActuatorType } from '@/types/construction/MechConfigurationSystem';
import {
  Facing,
  GameEventType,
  MovementType,
  PSRTrigger,
  type IPSRTriggeredPayload,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { UnitType } from '@/types/unit';

import { DEFAULT_COMPONENT_DAMAGE } from '../SimulationRunnerConstants';
import { createMinimalGrid } from '../SimulationRunnerSupport';
import {
  setTerrain,
  setTerrainFeatures,
  runScriptedMove,
  psrPayloads,
} from './movementPhase.behavior.test-helpers';

it('queues depth-aware entering-water PSRs from complex terrain features', () => {
  const target = { q: 1, r: 0 };
  const grid = setTerrainFeatures(createMinimalGrid(3), target, [
    { type: TerrainType.Water, level: 2 },
  ]);

  const { next, events } = runScriptedMove(
    grid,
    target,
    {
      abilities: ['tm_frogman'],
      unitType: UnitType.BATTLEMECH,
    },
    { movementType: MovementType.Walk },
  );
  const payloads = psrPayloads(events);

  expect(next.units['player-1'].position).toEqual(target);
  expect(next.units['player-1'].pendingPSRs).toContainEqual(
    expect.objectContaining({
      reasonCode: PSRTrigger.EnteringWater,
      terrainLevel: 2,
      additionalModifier: 0,
    }),
  );
  expect(payloads).toContainEqual(
    expect.objectContaining({
      unitId: 'player-1',
      reasonCode: PSRTrigger.EnteringWater,
      additionalModifier: 0,
      triggerSource: expect.stringMatching(/^movement-step:/),
    }),
  );
});

it('queues building-collapse PSRs when explicit unit load exceeds building CF', () => {
  const target = { q: 1, r: 0 };
  const grid = setTerrainFeatures(createMinimalGrid(3), target, [
    { type: TerrainType.Building, level: 2, constructionFactor: 40 },
  ]);

  const { next, events } = runScriptedMove(
    grid,
    target,
    {
      tonnage: 55,
      unitType: UnitType.BATTLEMECH,
    },
    { movementType: MovementType.Walk },
  );
  const payloads = psrPayloads(events);

  expect(next.units['player-1'].position).toEqual(target);
  expect(next.units['player-1'].pendingPSRs).toContainEqual(
    expect.objectContaining({
      reasonCode: PSRTrigger.BuildingCollapse,
      additionalModifier: 0,
    }),
  );
  expect(payloads).toContainEqual(
    expect.objectContaining({
      unitId: 'player-1',
      reasonCode: PSRTrigger.BuildingCollapse,
      triggerSource: expect.stringMatching(/^movement-step:/),
    }),
  );
});

it('does not invent building-collapse PSRs without explicit load metadata', () => {
  const target = { q: 1, r: 0 };
  const grid = setTerrainFeatures(createMinimalGrid(3), target, [
    { type: TerrainType.Building, level: 2, constructionFactor: 40 },
  ]);

  const { next, events } = runScriptedMove(
    grid,
    target,
    {
      unitType: UnitType.BATTLEMECH,
    },
    { movementType: MovementType.Walk },
  );

  expect(next.units['player-1'].position).toEqual(target);
  expect(next.units['player-1'].pendingPSRs).not.toContainEqual(
    expect.objectContaining({
      reasonCode: PSRTrigger.BuildingCollapse,
    }),
  );
  expect(psrPayloads(events)).not.toContainEqual(
    expect.objectContaining({
      reasonCode: PSRTrigger.BuildingCollapse,
    }),
  );
});

it('queues no PSR when a unit leaves water terrain', () => {
  // MegaMek 48fcb2f64 Entity.checkWaterMove rolls only for entering water.
  const target = { q: 1, r: 0 };
  const grid = setTerrain(
    createMinimalGrid(3),
    { q: 0, r: 0 },
    TerrainType.Water,
  );

  const { next, events } = runScriptedMove(grid, target);

  expect(next.units['player-1'].position).toEqual(target);
  expect(next.units['player-1'].pendingPSRs ?? []).toEqual([]);
  expect(psrPayloads(events)).toEqual([]);
});

it('queues skid PSRs when a running unit changes facing on pavement', () => {
  const target = { q: 0, r: -1 };
  const grid = setTerrain(createMinimalGrid(3), target, TerrainType.Pavement);

  const { next, events } = runScriptedMove(
    grid,
    target,
    {},
    {
      movementType: MovementType.Run,
      facing: Facing.Northeast,
    },
  );
  const payloads = psrPayloads(events);

  expect(next.units['player-1'].position).toEqual(target);
  expect(next.units['player-1'].pendingPSRs).toContainEqual(
    expect.objectContaining({ reasonCode: PSRTrigger.Skidding }),
  );
  expect(payloads).toContainEqual(
    expect.objectContaining({
      additionalModifier: -1,
      unitId: 'player-1',
      reasonCode: PSRTrigger.Skidding,
      triggerSource: expect.stringMatching(/^movement-step:/),
    }),
  );
});

const RUNNING_DAMAGE_REASON_CODES: readonly string[] = [
  PSRTrigger.RunningDamagedHip,
  PSRTrigger.RunningDamagedGyro,
];

function runningDamagePayloads(
  events: Parameters<typeof psrPayloads>[0],
): readonly IPSRTriggeredPayload[] {
  return psrPayloads(events).filter(
    (payload) =>
      payload.reasonCode !== undefined &&
      RUNNING_DAMAGE_REASON_CODES.includes(payload.reasonCode),
  );
}

it('queues one running-with-damage PSR when a hip- and gyro-damaged unit runs', () => {
  const target = { q: 1, r: 0 };
  const componentDamage = {
    ...DEFAULT_COMPONENT_DAMAGE,
    gyroHits: 1,
    actuators: { [ActuatorType.HIP]: true },
  };

  const { next, events } = runScriptedMove(
    createMinimalGrid(3),
    target,
    { componentDamage },
    { movementType: MovementType.Run },
  );

  expect(next.units['player-1'].position).toEqual(target);
  expect(next.units['player-1'].pendingPSRs).toEqual([
    expect.objectContaining({ reasonCode: PSRTrigger.RunningDamagedGyro }),
  ]);
  expect(runningDamagePayloads(events)).toEqual([
    expect.objectContaining({
      reasonCode: PSRTrigger.RunningDamagedGyro,
      triggerSource: expect.stringMatching(/^movement-step:/),
    }),
  ]);
});

it('queues one hip PSR for a multi-hex run, stamped on the last step', () => {
  const target = { q: 3, r: 0 };
  const componentDamage = {
    ...DEFAULT_COMPONENT_DAMAGE,
    actuators: { [ActuatorType.HIP]: true },
  };

  const { next, events } = runScriptedMove(
    createMinimalGrid(4),
    target,
    { componentDamage },
    { movementType: MovementType.Run },
  );
  const declared = events.find(
    (event) => event.type === GameEventType.MovementDeclared,
  )?.payload as { steps: readonly { index: number }[] };

  expect(next.units['player-1'].position).toEqual(target);
  expect(declared.steps.length).toBeGreaterThan(1);
  expect(runningDamagePayloads(events)).toEqual([
    expect.objectContaining({
      reasonCode: PSRTrigger.RunningDamagedHip,
      triggerSource: `movement-step:${declared.steps[declared.steps.length - 1].index}`,
    }),
  ]);
  expect(next.units['player-1'].pendingPSRs).toHaveLength(1);
});

it('queues no running-with-damage PSR for a walk by a damaged unit', () => {
  const componentDamage = {
    ...DEFAULT_COMPONENT_DAMAGE,
    gyroHits: 1,
    actuators: { [ActuatorType.HIP]: true },
  };

  const { events } = runScriptedMove(
    createMinimalGrid(3),
    { q: 1, r: 0 },
    { componentDamage },
    { movementType: MovementType.Walk },
  );

  expect(runningDamagePayloads(events)).toEqual([]);
});
