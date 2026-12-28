/**
 * What the target's own hex adds to a shot: 1 in a heavy industrial zone unless
 * the target is above it, and 1 for infantry in planted fields, on top of woods
 * and smoke (MegaMek 48fcb2f64 Compute.java:3228-3230, 3309-3311, 3332-3335).
 * The played battle, the computer's forecast and the simulator must agree.
 */
import type { IGameUnit } from '@/types/gameplay';

import { calculateTargetTerrainToHitModifier } from '@/simulation/runner/phases/weaponAttackTerrainModifiers';
import { GameSide } from '@/types/gameplay';
import {
  TerrainType,
  type ITerrainFeature,
} from '@/types/gameplay/TerrainTypes';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  makeInfantryUnit,
  SAMPLE_BA_INIT,
  SAMPLE_VEHICLE_INIT,
} from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';
import { previewHexAttack } from '@/utils/gameplay/hexAttack';
import { START_FIRES } from '@/utils/gameplay/hexFireId';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';
import { calculateStrafingTerrainModifier } from '@/utils/gameplay/toHit/environmentModifiers';

import { applyInteractiveSessionAttack } from '../InteractiveSession.actions.attack';
import { makeGrid, makeMediumLaser, newEvents } from './attackSessionFixtures';
import {
  declaration,
  forecast,
  inputFor,
  plan,
  simulate,
} from './rangedAttackAgreementFixtures';
import { TARGET_HEX, twoHexBattle } from './twoHexBattle.test-helpers';

const laser = makeMediumLaser('laser');

const INDUSTRY: ITerrainFeature = {
  type: TerrainType.HeavyIndustrial,
  level: 1,
};
const TALL_INDUSTRY: ITerrainFeature = { ...INDUSTRY, level: 2 };
const FIELD: ITerrainFeature = { type: TerrainType.PlantedField, level: 1 };
const WOODS: ITerrainFeature = { type: TerrainType.LightWoods, level: 1 };

const MEK: Partial<IGameUnit> = {};
const PLATOON: Partial<IGameUnit> = {
  unitType: UnitType.INFANTRY,
  infantryInit: makeInfantryUnit(),
};
const SQUAD: Partial<IGameUnit> = {
  unitType: UnitType.BATTLE_ARMOR,
  battleArmorInit: SAMPLE_BA_INIT,
};
const TANK: Partial<IGameUnit> = {
  unitType: UnitType.VEHICLE,
  vehicleInit: SAMPLE_VEHICLE_INIT,
};
const vtol = (altitude: number): Partial<IGameUnit> => ({
  unitType: UnitType.VTOL,
  vehicleInit: {
    ...SAMPLE_VEHICLE_INIT,
    motionType: GroundMotionType.VTOL,
    altitude,
  },
});

const boardWith = (features: readonly ITerrainFeature[]) =>
  makeGrid(8, [
    { coord: TARGET_HEX, terrain: terrainStringFromFeatures(features) },
  ]);

const SMOKE: ITerrainFeature = { type: TerrainType.Smoke, level: 1 };
const BUILDING: ITerrainFeature = {
  type: TerrainType.Building,
  level: 1,
  buildingId: 'depot',
  constructionFactor: 40,
};
const FUEL_TANK: ITerrainFeature = {
  type: TerrainType.Building,
  level: 1,
  fuelTankElevation: 3,
};

/** The target number of the same shot at a hex with these features. */
function targetNumbers(
  target: Partial<IGameUnit>,
  features: readonly ITerrainFeature[],
) {
  const session = twoHexBattle(target);
  const board = boardWith(features);
  const played = applyInteractiveSessionAttack(
    inputFor(session, [laser], board),
  );
  const simulated = simulate(session, laser, plan(laser), 1, board);
  return {
    played: declaration(newEvents(session, played)).toHitNumber,
    computer: forecast(session, laser, board),
    simulated: declaration(simulated.events).toHitNumber,
  };
}

describe("the terrain of the target's hex", () => {
  it.each<[string, Partial<IGameUnit>, readonly ITerrainFeature[], number]>([
    ["a 'Mech in heavy industry", MEK, [INDUSTRY], 1],
    ['a tank in heavy industry', TANK, [INDUSTRY], 1],
    ['a platoon in heavy industry', PLATOON, [INDUSTRY], 1],
    ['a VTOL level with the industry', vtol(1), [INDUSTRY], 1],
    ['a VTOL above the industry', vtol(2), [INDUSTRY], 0],
    ['a VTOL level with tall industry', vtol(2), [TALL_INDUSTRY], 1],
    ['a VTOL above industry in smoke', vtol(2), [INDUSTRY, SMOKE], 0],
    ['a VTOL below a fuel tank', vtol(2), [INDUSTRY, FUEL_TANK], 1],
    ["a 'Mech in woods and industry", MEK, [WOODS, INDUSTRY], 2],
    ['a platoon in planted fields', PLATOON, [FIELD], 1],
    ['a squad in planted fields', SQUAD, [FIELD], 1],
    ["a 'Mech in planted fields", MEK, [FIELD], 0],
    ['a tank in planted fields', TANK, [FIELD], 0],
    ['a platoon in woods and planted fields', PLATOON, [WOODS, FIELD], 2],
  ])('%s', (_name, target, features, added) => {
    const clear = targetNumbers(target, []);
    expect(targetNumbers(target, features)).toEqual({
      played: clear.played + added,
      computer: clear.computer + added,
      simulated: clear.simulated + added,
    });
  });

  it.each<[Partial<IGameUnit>, readonly ITerrainFeature[], string]>([
    [MEK, [INDUSTRY], 'Target in a heavy industrial zone: +1'],
    [
      MEK,
      [WOODS, INDUSTRY],
      'Target in light woods and a heavy industrial zone: +2',
    ],
    [PLATOON, [FIELD], 'Target in planted fields: +1'],
  ])('names what it counted', (target, features, description) => {
    const { e1 } = twoHexBattle(target).currentState.units;
    expect(
      calculateTargetTerrainToHitModifier(boardWith(features), TARGET_HEX, e1)
        ?.description,
    ).toBe(description);
  });

  // With no unit as the target nothing stands above the industry
  // (Compute.java:3228-3230, ComputeTerrainMods.java:184-193).
  it.each<['building' | 'woods' | 'ignite', ITerrainFeature]>([
    ['building', BUILDING],
    ['woods', WOODS],
    ['ignite', WOODS],
  ])('counts industry in a shot at the hex itself (%s)', (targetKind, aim) => {
    const shotAt = (features: readonly ITerrainFeature[]) => {
      const { shot } = previewHexAttack({
        session: twoHexBattle(MEK, [START_FIRES]),
        grid: boardWith(features),
        attackerId: 'p1',
        hex: TARGET_HEX,
        targetKind,
        unitWeapons: [laser],
      }).weapons[0];
      if (shot?.toHitNumber === undefined)
        throw new Error('No shot at the hex');
      return shot.toHitNumber;
    };
    const plain = shotAt([aim]);
    expect(shotAt([aim, INDUSTRY])).toBe(plain + 1);
    expect(shotAt([aim, FIELD, SMOKE])).toBe(plain);
  });

  // ComputeToHitIsImpossible.java:397-416 refuses a hex like any other target.
  it('gives no shot at a hex to a Mek with destroyed sensors', () => {
    const session = twoHexBattle(MEK);
    const { p1 } = session.currentState.units;
    const blind = {
      ...p1,
      componentDamage: { ...p1.componentDamage!, sensorHits: 2 },
    };
    const { units } = session.currentState;
    const [weapon] = previewHexAttack({
      session: {
        ...session,
        currentState: {
          ...session.currentState,
          units: { ...units, p1: blind },
        },
      },
      grid: boardWith([BUILDING]),
      attackerId: 'p1',
      hex: TARGET_HEX,
      targetKind: 'building',
      unitWeapons: [laser],
    }).weapons;

    expect(weapon).toMatchObject({ blocked: 'Attacker sensors destroyed' });
    expect(weapon.shot).toBeUndefined();
  });

  it('counts only woods and smoke in the hex a strafing run comes from', () => {
    // Compute.java:3339-3405, getStrafingTerrainModifier.
    const terrain = (features: readonly ITerrainFeature[]) => ({
      terrain: terrainStringFromFeatures(features),
    });
    expect(calculateStrafingTerrainModifier(terrain([INDUSTRY, FIELD]))).toBe(
      0,
    );
    expect(calculateStrafingTerrainModifier(terrain([WOODS, INDUSTRY]))).toBe(
      1,
    );
    expect(calculateStrafingTerrainModifier(undefined)).toBe(0);
  });
});
