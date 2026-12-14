/**
 * Focused runner integration tests for shared damageable cover resolution (F1/F2/F3).
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`):
 * `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * - `megamek/src/megamek/common/LosEffects.java:1526-1534,1771-1809`
 * - `megamek/src/megamek/common/actions/WeaponAttackAction.java:783-804`
 * - `megamek/src/megamek/common/actions/compute/ComputeToHit.java:699-710`
 * - `megamek/src/megamek/common/weapons/handlers/WeaponHandler.java:1643-1656,1668-1692`
 */

import type {
  IGameEvent,
  IGameState,
  IHex,
  IHexGrid,
  IUnitGameState,
} from '@/types/gameplay';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  TerrainType,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { buildDefaultCriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';
import {
  terrainFeaturesFromString,
  terrainStringFromFeatures,
} from '@/utils/gameplay/terrainEncoding';

import type { IAttackEvent } from '../../../ai/AIPlayerEvents';
import type { IWeapon } from '../../../ai/types';

import { createMinimalUnitState } from '../../SimulationRunnerSupport';
import { resolveWeaponHit } from '../weaponAttackHitResolution';
import { buildWeaponAttackShotContext } from '../weaponAttackShotContext';

const MEDIUM_LASER: IWeapon = {
  id: 'ml-1',
  name: 'Medium Laser',
  damage: 5,
  heat: 3,
  minRange: 0,
  shortRange: 3,
  mediumRange: 6,
  longRange: 9,
  ammoPerTon: -1,
  destroyed: false,
  location: 'right_torso',
};

const LRM_10: IWeapon = {
  id: 'lrm-10',
  name: 'LRM-10',
  damage: 10,
  heat: 4,
  minRange: 6,
  shortRange: 7,
  mediumRange: 14,
  longRange: 21,
  ammoPerTon: 12,
  destroyed: false,
  location: 'left_torso',
};

function declareShot(weapon: IWeapon): IAttackEvent {
  return {
    type: GameEventType.AttackDeclared,
    payload: { attackerId: 'p1', targetId: 'e1', weapons: [weapon.id] },
  };
}

function makeMechState(
  id: string,
  side: GameSide,
  position: { q: number; r: number },
  facing: Facing,
): IUnitGameState {
  return {
    ...createMinimalUnitState(id, side, position),
    facing,
    secondaryFacing: facing,
    gunnery: 4,
    piloting: 5,
    armor: {
      center_torso: 20,
      right_torso: 15,
      left_torso: 15,
      head: 9,
      left_leg: 14,
      right_leg: 14,
    },
    structure: {
      center_torso: 16,
      right_torso: 12,
      left_torso: 12,
      head: 3,
      left_leg: 12,
      right_leg: 12,
    },
    unitType: UnitType.BATTLEMECH,
  };
}

function makeGridWithOverrides(
  overrides: Readonly<
    Record<string, Partial<Pick<IHex, 'terrain' | 'elevation'>>>
  >,
): IHexGrid {
  const base = createMinimalGrid(4);
  const hexes = new Map(base.hexes);
  for (const [key, patch] of Object.entries(overrides)) {
    const existing = hexes.get(key);
    if (existing) {
      hexes.set(key, { ...existing, ...patch });
    }
  }
  return { ...base, hexes };
}

function buildWeaponPhaseState(options: {
  readonly units: readonly IUnitGameState[];
}): IGameState {
  return {
    gameId: 'runner-damageable-cover-test',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.WeaponAttack,
    activationIndex: 0,
    turnEvents: [],
    units: Object.fromEntries(options.units.map((unit) => [unit.id, unit])),
  };
}

describe('weaponAttackShotContext — shared damageable cover (F1/F2/F3)', () => {
  it('detects distinct fuel-tank elevation (level 0, fuelTankElevation 1) and exhausts it on covered leg absorption (F2)', () => {
    const fuelTankTerrain = terrainStringFromFeatures([
      {
        type: TerrainType.Building,
        level: 0,
        fuelTankElevation: 1,
        fuelTankId: 'ft-1',
        constructionFactor: 4,
      },
    ]);
    const grid = makeGridWithOverrides({
      '1,0': { terrain: fuelTankTerrain },
    });
    const attacker = makeMechState(
      'p1',
      GameSide.Player,
      { q: 0, r: 0 },
      Facing.Southeast,
    );
    const target = makeMechState(
      'e1',
      GameSide.Opponent,
      { q: 2, r: 0 },
      Facing.Northwest,
    );
    const state = buildWeaponPhaseState({
      units: [attacker, target],
    });
    const events: IGameEvent[] = [];

    const shotContext = buildWeaponAttackShotContext({
      currentState: state,
      events,
      gameId: state.gameId,
      unitId: 'p1',
      weaponId: MEDIUM_LASER.id,
      d6Roller: () => 4,
      grid,
      attackEvent: declareShot(MEDIUM_LASER),
      attackerNow: state.units.p1!,
      targetNow: state.units.e1!,
      targetId: 'e1',
      baseWeapon: MEDIUM_LASER,
      selectedMode: undefined,
      ammoWeaponType: MEDIUM_LASER.name,
    });

    expect(shotContext?.targetPartialCover).toBe(true);
    expect(shotContext?.damageableCoverProvider).toMatchObject({
      coord: { q: 1, r: 0 },
      kind: 'fuel-tank',
      fuelTankId: 'ft-1',
      constructionFactor: 4,
    });

    const rollQueue = [2, 3]; // total 5 -> right_leg on front table
    let idx = 0;
    const afterHit = resolveWeaponHit({
      currentState: state,
      events,
      gameId: state.gameId,
      unitId: 'p1',
      targetId: 'e1',
      weaponId: MEDIUM_LASER.id,
      weapon: MEDIUM_LASER,
      attackRoll: 8,
      toHitNumber: 5,
      firingArc: 'front',
      partialCover: shotContext!.targetPartialCover,
      damageableCoverProvider: shotContext!.damageableCoverProvider,
      grid,
      d6Roller: () => rollQueue[idx++] ?? 1,
      getOrSeedManifest: () => buildDefaultCriticalSlotManifest(),
    });

    const terrainChanged = events.find(
      (event) => event.type === GameEventType.TerrainChanged,
    );
    expect(terrainChanged?.payload).toMatchObject({
      hex: { q: 1, r: 0 },
      terrain: TerrainType.Clear,
      reason: 'damageable_cover_hit',
      sourceUnitId: 'p1',
    });
    expect(afterHit.terrainOverrides?.['1,0']?.terrain).toBe(TerrainType.Clear);
    expect(grid.hexes.get('1,0')?.terrain).toBe(TerrainType.Clear);
  });

  it('routes indirect fire to the short building in the target hex and leaves spotter cover alone', () => {
    const shortBuilding = terrainStringFromFeatures([
      {
        type: TerrainType.Building,
        level: 1,
        buildingId: 'target-short-bldg',
        constructionFactor: 15,
      },
    ]);
    const spotterSideBuilding = terrainStringFromFeatures([
      {
        type: TerrainType.Building,
        level: 1,
        buildingId: 'spotter-side-bldg',
        constructionFactor: 15,
      },
    ]);
    const grid = makeGridWithOverrides({
      '0,-1': { elevation: 4 }, // Blocks direct LOS (0,0) -> (0,-2)
      '0,-2': { terrain: shortBuilding },
      '1,-2': { terrain: spotterSideBuilding }, // On spotter LOS (2,-2) -> (0,-2)
    });
    const attacker = makeMechState(
      'p1',
      GameSide.Player,
      { q: 0, r: 0 },
      Facing.North,
    );
    const spotter = makeMechState(
      'spotter',
      GameSide.Player,
      { q: 2, r: -2 },
      Facing.Southwest,
    );
    const target = makeMechState(
      'e1',
      GameSide.Opponent,
      { q: 0, r: -2 },
      Facing.South,
    );
    const state = buildWeaponPhaseState({
      units: [attacker, spotter, target],
    });
    const events: IGameEvent[] = [];

    const shotContext = buildWeaponAttackShotContext({
      currentState: state,
      events,
      gameId: state.gameId,
      unitId: 'p1',
      weaponId: LRM_10.id,
      d6Roller: () => 4,
      grid,
      attackEvent: declareShot(LRM_10),
      attackerNow: state.units.p1!,
      targetNow: state.units.e1!,
      targetId: 'e1',
      baseWeapon: LRM_10,
      selectedMode: undefined,
      ammoWeaponType: LRM_10.name,
    });

    expect(shotContext?.indirectFireResolution?.isIndirect).toBe(true);
    expect(shotContext?.targetPartialCover).toBe(true);
    expect(shotContext?.damageableCoverProvider).toMatchObject({
      coord: { q: 0, r: -2 },
      kind: 'building',
      buildingId: 'target-short-bldg',
      constructionFactor: 15,
    });

    const rollQueue = [2, 3];
    let idx = 0;
    const afterHit = resolveWeaponHit({
      currentState: state,
      events,
      gameId: state.gameId,
      unitId: 'p1',
      targetId: 'e1',
      weaponId: LRM_10.id,
      weapon: LRM_10,
      attackRoll: 12,
      toHitNumber: 10,
      firingArc: 'front',
      partialCover: shotContext!.targetPartialCover,
      damageableCoverProvider: shotContext!.damageableCoverProvider,
      grid,
      d6Roller: () => rollQueue[idx++] ?? 1,
      getOrSeedManifest: () => buildDefaultCriticalSlotManifest(),
    });

    const terrainChanged = events.find(
      (event) => event.type === GameEventType.TerrainChanged,
    );
    expect(terrainChanged?.payload).toMatchObject({
      hex: { q: 0, r: -2 },
      reason: 'damageable_cover_hit',
    });
    expect(
      terrainFeaturesFromString(
        afterHit.terrainOverrides?.['0,-2']?.terrain ?? '',
      )[0],
    ).toMatchObject({
      buildingId: 'target-short-bldg',
      constructionFactor: 5,
    });
    // Spotter-side building must remain completely untouched.
    expect(grid.hexes.get('1,-2')?.terrain).toBe(spotterSideBuilding);
  });

  it('does not attach an adjacent building provider when depth-1 water supplies target cover', () => {
    const adjacentBuilding = terrainStringFromFeatures([
      {
        type: TerrainType.Building,
        level: 1,
        buildingId: 'behind-water-bldg',
        constructionFactor: 15,
      },
    ]);
    const grid = makeGridWithOverrides({
      '1,0': { terrain: adjacentBuilding },
      '2,0': { terrain: TerrainType.Water },
    });
    const attacker = makeMechState(
      'p1',
      GameSide.Player,
      { q: 0, r: 0 },
      Facing.Southeast,
    );
    const target = makeMechState(
      'e1',
      GameSide.Opponent,
      { q: 2, r: 0 },
      Facing.Northwest,
    );
    const state = buildWeaponPhaseState({
      units: [attacker, target],
    });

    const shotContext = buildWeaponAttackShotContext({
      currentState: state,
      events: [],
      gameId: state.gameId,
      unitId: 'p1',
      weaponId: MEDIUM_LASER.id,
      d6Roller: () => 4,
      grid,
      attackEvent: declareShot(MEDIUM_LASER),
      attackerNow: state.units.p1!,
      targetNow: state.units.e1!,
      targetId: 'e1',
      baseWeapon: MEDIUM_LASER,
      selectedMode: undefined,
      ammoWeaponType: MEDIUM_LASER.name,
    });

    expect(shotContext?.targetPartialCover).toBe(true);
    expect(shotContext?.damageableCoverProvider).toBeUndefined();
  });
});
