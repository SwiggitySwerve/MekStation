/**
 * Phase 2 A8b/A8c/A8d regression suite for SimulationRunner ranged attack
 * terrain, spotter intervening terrain, grounded DropShip LOS, and aircraft
 * range and minimum-range parity with InteractiveSession.
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`
 * = `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `megamek/src/megamek/common/compute/Compute.java:3184-3337` (target woods
 *   +1/+2 and smoke +1/+2 stack; no water -1, no swamp +1, no general building
 *   +1 stacked on partial cover)
 * - `megamek/src/megamek/common/actions/compute/ComputeToHit.java:371-372,458,476`
 *   (indirect fire LOS & intervening terrain come from spotter->target LOS;
 *   NARC spotter is target hex with 0 intervening hexes)
 * - `megamek/src/megamek/common/LosEffects.java:1490,1536-1548,1578-1587,2050-2060`
 *   (grounded active DropShips block intervening LOS as 10-level tall
 *   buildings; endpoint hexes and airborne/destroyed DropShips do not block)
 * - `megamek/src/megamek/common/compute/Compute.java:1670-1674,7214-7216`
 *   (minimum range applies only when `Compute.isGroundToGround(attacker, target)`)
 * - `megamek/src/megamek/common/compute/Compute.java:2018-2065` (ground fire
 *   adds 2 x altitude to the range to an aircraft in flight)
 * - `megamek/src/megamek/common/actions/compute/ComputeTargetToHitMods.java:348-369`
 *   (+1 nose-on, +2 from the side)
 * - `megamek/src/megamek/common/actions/compute/ComputeAeroAttackerToHitMods.java:225-290`
 *   (+2 to strike the ground)
 *
 * A grounded aircraft (altitude 0) behaves as a ground unit. Indirect fire
 * against airborne targets is rejected (`aerospace/groundToAir.ts`).
 */

import type { IAdaptedUnit } from '@/engine/types';
import type {
  IAttackInvalidPayload,
  IGameEvent,
  IGameState,
  IHex,
  IHexGrid,
} from '@/types/gameplay';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import {
  Facing,
  GameEventType,
  GameSide,
  MovementType,
  TerrainType,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { unitsPassing } from '@/utils/gameplay/aerospace/flightAttack';
import { INDIRECT_FIRE_AIRBORNE_TARGET_REJECTION } from '@/utils/gameplay/aerospace/groundToAir';
import { createAerospaceCombatState } from '@/utils/gameplay/aerospace/state';
import {
  addC3Network,
  createC3MasterSlaveNetwork,
  createC3Unit,
  createEmptyC3State,
} from '@/utils/gameplay/c3Network';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';
import { aggregateModifiers, createBaseModifier } from '@/utils/gameplay/toHit';
import { weaponAttackDistance } from '@/utils/gameplay/weaponAttackDistance';

import type { IWeapon } from '../../../ai/types';

import { createMinimalUnitState } from '../../SimulationRunnerSupport';
import { validateLineOfSightForAttack } from '../weaponAttackLineOfSight';
import { buildWeaponAttackModifierPayload } from '../weaponAttackModifierPayload';
import { buildWeaponAttackShotContext } from '../weaponAttackShotContext';
import { calculateTargetTerrainToHitModifier } from '../weaponAttackTerrainModifiers';
import {
  declaredAttackPayload,
  makeAdaptedHovercraft,
  makeAdaptedMech,
  MEDIUM_LASER,
  sessionOf,
} from './weaponAttackSession.test-helpers';

const LRM_10: IWeapon = {
  id: 'lrm-10-1',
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

function makeAeroCombatState(altitude: number) {
  return {
    kind: 'aero' as const,
    state: createAerospaceCombatState({
      maxSI: 8,
      armorByArc: { nose: 20, aft: 10, leftWing: 15, rightWing: 15 },
      heatSinks: 10,
      fuelPoints: 400,
      safeThrust: 5,
      maxThrust: 8,
      altitude,
    }),
  };
}

function makeAdaptedAero(
  id: string,
  side: GameSide,
  position: { q: number; r: number },
  facing: Facing,
  altitude: number,
  unitType: UnitType = UnitType.AEROSPACE,
): IAdaptedUnit {
  return {
    ...createMinimalUnitState(id, side, position),
    facing,
    secondaryFacing: facing,
    walkMP: 0,
    runMP: 0,
    jumpMP: 0,
    heatSinks: 10,
    tonnage: 50,
    weapons: [MEDIUM_LASER],
    armor: { nose: 20, aft: 10, left_wing: 15, right_wing: 15 },
    structure: { structural_integrity: 8 },
    unitType,
    aerospaceInit: {
      maxSI: 8,
      armorByArc: { nose: 20, aft: 10, leftWing: 15, rightWing: 15 },
      heatSinks: 10,
      fuelPoints: 400,
      safeThrust: 5,
      maxThrust: 8,
      altitude,
    },
  };
}

function makeGridWithOverrides(
  radius: number,
  overrides: Readonly<
    Record<string, Partial<Pick<IHex, 'elevation' | 'terrain'>>>
  >,
): IHexGrid {
  const grid = createMinimalGrid(radius);
  for (const [key, patch] of Object.entries(overrides)) {
    const existing = grid.hexes.get(key);
    if (!existing) {
      throw new Error(`Hex ${key} not in grid of radius ${radius}`);
    }
    grid.hexes.set(key, {
      ...existing,
      ...(patch.elevation !== undefined ? { elevation: patch.elevation } : {}),
      ...(patch.terrain !== undefined ? { terrain: patch.terrain } : {}),
    });
  }
  return grid;
}

function runShotContext(options: {
  readonly state: IGameState;
  readonly grid: IHexGrid;
  readonly attackerId: string;
  readonly targetId: string;
  readonly weapon?: IWeapon;
  readonly optionalRules?: readonly string[];
  readonly events?: IGameEvent[];
}) {
  const weapon = options.weapon ?? MEDIUM_LASER;
  const events = options.events ?? [];
  return {
    events,
    shotContext: buildWeaponAttackShotContext({
      currentState: options.state,
      events,
      gameId: 'sim-terrain-los-alt',
      unitId: options.attackerId,
      weaponId: weapon.id,
      grid: options.grid,
      optionalRules: options.optionalRules ?? [],
      attackEvent: {
        type: GameEventType.AttackDeclared,
        payload: {
          attackerId: options.attackerId,
          targetId: options.targetId,
          weapons: [weapon.id],
        },
      },
      attackerNow: options.state.units[options.attackerId]!,
      targetNow: options.state.units[options.targetId]!,
      targetId: options.targetId,
      baseWeapon: weapon,
      selectedMode: undefined,
      ammoWeaponType: weapon.name,
    }),
  };
}

describe('SimulationRunner final target number', () => {
  it.each([
    { gunnery: 4, indirect: 2, homing: 0, expected: 13 },
    { gunnery: 6, indirect: 0, homing: -1, expected: 13 },
    { gunnery: 5, indirect: 0, homing: -1, expected: 12 },
  ])(
    'sums all terms before applying the cap ($gunnery, $indirect, $homing)',
    ({ gunnery, indirect, homing, expected }) => {
      const attacker = createMinimalUnitState('p1', GameSide.Player, {
        q: 0,
        r: 0,
      });
      const target = createMinimalUnitState('e1', GameSide.Opponent, {
        q: 10,
        r: 0,
      });
      const toHitCalc = aggregateModifiers([
        createBaseModifier(gunnery),
        {
          name: 'Range (Long)',
          value: 4,
          source: 'range',
          description: 'Long',
        },
        { name: 'Heat', value: 4, source: 'heat', description: 'Heat' },
      ]);
      const declared = buildWeaponAttackModifierPayload({
        attacker,
        target,
        targetPosition: target.position,
        weapon: LRM_10,
        toHitCalc,
        indirectFirePenalty: indirect,
        iNarcHomingModifier: homing
          ? { name: 'Homing', value: homing, source: 'equipment' }
          : null,
        iNarcHaywireModifier: null,
        grid: undefined,
        lineOfSight: { permitted: true, indirectFireResolution: null },
        environmentalConditions: undefined,
      });
      expect(declared.modifiers.reduce((sum, mod) => sum + mod.value, 0)).toBe(
        gunnery + 8 + indirect + homing,
      );
      expect(declared.toHitNumber).toBe(expected);
    },
  );
});

describe('SimulationRunner ranged attack parity — terrain, spotter LOS, DropShip LOS, altitude vs min-range (A8b/c/d)', () => {
  describe('terrain-free control', () => {
    it('keeps clear direct-fire ground-to-ground control at TN 4 with zero terrain, cover, or altitude modifiers', () => {
      const grid = makeGridWithOverrides(4, {});
      const attacker = makeAdaptedMech(
        'p1',
        GameSide.Player,
        { q: 0, r: 0 },
        Facing.Northeast,
      );
      const target = makeAdaptedMech(
        'e1',
        GameSide.Opponent,
        { q: 2, r: 0 },
        Facing.Southwest,
      );
      const session = sessionOf(grid, [attacker], [target]);

      const { shotContext } = runShotContext({
        state: session.getSession().currentState,
        grid,
        attackerId: 'p1',
        targetId: 'e1',
      });
      session.applyAttack('p1', 'e1', [MEDIUM_LASER.id]);
      const liveDeclared = declaredAttackPayload(session);

      expect(shotContext).toBeDefined();
      expect(shotContext!.targetPartialCover).toBe(false);
      expect(shotContext!.declaredAttack.toHitNumber).toBe(4);
      expect(shotContext!.declaredAttack.toHitNumber).toBe(
        liveDeclared.toHitNumber,
      );
      expect(
        shotContext!.declaredAttack.modifiers.some((modifier) =>
          [
            'Target Terrain',
            'Intervening Terrain',
            'Partial Cover',
            'Aircraft',
          ].includes(modifier.name),
        ),
      ).toBe(false);
    });
  });

  describe('A8b — target terrain uses shared calculateTargetTerrainModifierFromHex', () => {
    const cases: readonly {
      readonly label: string;
      readonly targetTerrain: string;
      readonly expectedTn: number;
      readonly expectedTargetTerrainValue: number | null;
      readonly expectedPartialCover: boolean;
    }[] = [
      {
        label: 'depth-1 water (cover +1 only, no Target Terrain -1)',
        targetTerrain: terrainStringFromFeatures([
          { type: TerrainType.Water, level: 1 },
        ]),
        expectedTn: 5,
        expectedTargetTerrainValue: null,
        expectedPartialCover: true,
      },
      {
        label: 'swamp (no cover, no Target Terrain +1)',
        targetTerrain: terrainStringFromFeatures([
          { type: TerrainType.Swamp, level: 1 },
        ]),
        expectedTn: 4,
        expectedTargetTerrainValue: null,
        expectedPartialCover: false,
      },
      {
        label:
          'building (partial cover +1 only, no Target Terrain +1 double-count)',
        targetTerrain: terrainStringFromFeatures([
          { type: TerrainType.Building, level: 1 },
        ]),
        expectedTn: 5,
        expectedTargetTerrainValue: null,
        expectedPartialCover: true,
      },
      {
        label: 'heavy smoke level 2 (Target Terrain +2)',
        targetTerrain: terrainStringFromFeatures([
          { type: TerrainType.Smoke, level: 2 },
        ]),
        expectedTn: 6,
        expectedTargetTerrainValue: 2,
        expectedPartialCover: false,
      },
      {
        label: 'light woods + light smoke stacked (Target Terrain +2)',
        targetTerrain: terrainStringFromFeatures([
          { type: TerrainType.LightWoods, level: 1 },
          { type: TerrainType.Smoke, level: 1 },
        ]),
        expectedTn: 6,
        expectedTargetTerrainValue: 2,
        expectedPartialCover: false,
      },
      {
        label: 'heavy woods control (Target Terrain +2)',
        targetTerrain: terrainStringFromFeatures([
          { type: TerrainType.HeavyWoods, level: 1 },
        ]),
        expectedTn: 6,
        expectedTargetTerrainValue: 2,
        expectedPartialCover: false,
      },
    ];

    it.each(cases)(
      'matches InteractiveSession for BattleMech target in $label',
      ({
        targetTerrain,
        expectedTn,
        expectedTargetTerrainValue,
        expectedPartialCover,
      }) => {
        const grid = makeGridWithOverrides(4, {
          '2,0': { terrain: targetTerrain },
        });
        const attacker = makeAdaptedMech(
          'p1',
          GameSide.Player,
          { q: 0, r: 0 },
          Facing.Northeast,
        );
        const target = makeAdaptedMech(
          'e1',
          GameSide.Opponent,
          { q: 2, r: 0 },
          Facing.Southwest,
        );
        const session = sessionOf(grid, [attacker], [target]);

        const { shotContext } = runShotContext({
          state: session.getSession().currentState,
          grid,
          attackerId: 'p1',
          targetId: 'e1',
        });
        session.applyAttack('p1', 'e1', [MEDIUM_LASER.id]);
        const liveDeclared = declaredAttackPayload(session);

        expect(shotContext).toBeDefined();
        expect(shotContext!.targetPartialCover).toBe(expectedPartialCover);
        expect(shotContext!.declaredAttack.toHitNumber).toBe(expectedTn);
        expect(shotContext!.declaredAttack.toHitNumber).toBe(
          liveDeclared.toHitNumber,
        );

        const targetTerrainMod = shotContext!.declaredAttack.modifiers.find(
          (modifier) => modifier.name === 'Target Terrain',
        );
        if (expectedTargetTerrainValue === null) {
          expect(targetTerrainMod).toBeUndefined();
        } else {
          expect(targetTerrainMod).toMatchObject({
            name: 'Target Terrain',
            value: expectedTargetTerrainValue,
            source: 'terrain',
          });
        }
      },
    );

    it('keeps hovercraft on depth-1 water at TN 4 (no cover and no Target Terrain -1), matching InteractiveSession', () => {
      const grid = makeGridWithOverrides(4, {
        '2,0': { terrain: TerrainType.Water },
      });
      const attacker = makeAdaptedMech(
        'p1',
        GameSide.Player,
        { q: 0, r: 0 },
        Facing.Northeast,
      );
      const target = makeAdaptedHovercraft(
        'e-veh',
        GameSide.Opponent,
        { q: 2, r: 0 },
        Facing.Southwest,
      );
      const session = sessionOf(grid, [attacker], [target]);

      const { shotContext } = runShotContext({
        state: session.getSession().currentState,
        grid,
        attackerId: 'p1',
        targetId: 'e-veh',
      });
      session.applyAttack('p1', 'e-veh', [MEDIUM_LASER.id]);
      const liveDeclared = declaredAttackPayload(session);

      expect(shotContext).toBeDefined();
      expect(shotContext!.targetPartialCover).toBe(false);
      expect(shotContext!.declaredAttack.toHitNumber).toBe(4);
      expect(shotContext!.declaredAttack.toHitNumber).toBe(
        liveDeclared.toHitNumber,
      );
      expect(
        calculateTargetTerrainToHitModifier(grid, { q: 2, r: 0 }),
      ).toBeNull();
    });

    it('preserves Terrain Master defensive SPA hydration alongside shared target terrain calculation', () => {
      const grid = makeGridWithOverrides(4, {
        '2,0': { terrain: TerrainType.LightWoods },
      });
      const baseState = sessionOf(
        grid,
        [
          makeAdaptedMech(
            'p1',
            GameSide.Player,
            { q: 0, r: 0 },
            Facing.Northeast,
          ),
        ],
        [
          makeAdaptedMech(
            'e1',
            GameSide.Opponent,
            { q: 2, r: 0 },
            Facing.Southwest,
          ),
        ],
      ).getSession().currentState;

      const stateWithSpa: IGameState = {
        ...baseState,
        units: {
          ...baseState.units,
          e1: {
            ...baseState.units.e1!,
            movementThisTurn: MovementType.Walk,
            abilities: ['tm_forest_ranger'],
          },
        },
      };

      const { shotContext } = runShotContext({
        state: stateWithSpa,
        grid,
        attackerId: 'p1',
        targetId: 'e1',
      });

      expect(shotContext).toBeDefined();
      expect(shotContext!.declaredAttack.toHitNumber).toBe(6);
      expect(shotContext!.declaredAttack.modifiers).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'Target Terrain', value: 1 }),
          expect.objectContaining({ name: 'Forest Ranger', value: 1 }),
        ]),
      );
    });
  });

  describe('A8c — spotter intervening terrain on indirect fire', () => {
    it('applies intervening terrain along spotter->target LOS for indirect fire, matching InteractiveSession', () => {
      // Attacker (0,0) -> Target (0,-2) is blocked by level-4 hill at (0,-1).
      // Spotter (2,-2) -> Target (0,-2) passes through Light Woods at (1,-2).
      const grid = makeGridWithOverrides(5, {
        '0,-1': { elevation: 4 },
        '1,-2': { terrain: TerrainType.LightWoods },
      });
      const attacker = makeAdaptedMech(
        'p1',
        GameSide.Player,
        { q: 0, r: 0 },
        Facing.North,
        [LRM_10],
      );
      const spotter = makeAdaptedMech(
        'spotter',
        GameSide.Player,
        { q: 2, r: -2 },
        Facing.Southwest,
        [MEDIUM_LASER],
      );
      const target = makeAdaptedMech(
        'e1',
        GameSide.Opponent,
        { q: 0, r: -2 },
        Facing.South,
        [MEDIUM_LASER],
      );
      const session = sessionOf(grid, [attacker, spotter], [target]);

      const { shotContext } = runShotContext({
        state: session.getSession().currentState,
        grid,
        attackerId: 'p1',
        targetId: 'e1',
        weapon: LRM_10,
      });
      session.applyAttack('p1', 'e1', [LRM_10.id], { [LRM_10.id]: 'Indirect' });
      const liveDeclared = declaredAttackPayload(session);

      // Gunnery 4 + MinRange 5 (min 6 at dist 2) + Indirect 1 + Spotter Intervening Light Woods 1 = 11.
      expect(shotContext).toBeDefined();
      expect(shotContext!.indirectFireResolution?.basis).toBe('los');
      expect(shotContext!.indirectFireResolution?.spotterId).toBe('spotter');
      expect(shotContext!.declaredAttack.toHitNumber).toBe(11);
      expect(shotContext!.declaredAttack.toHitNumber).toBe(
        liveDeclared.toHitNumber,
      );
      expect(shotContext!.declaredAttack.modifiers).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'Indirect fire', value: 1 }),
          expect.objectContaining({
            name: 'Intervening Terrain',
            value: 1,
            source: 'terrain',
          }),
        ]),
      );
    });

    it('adds no Intervening Terrain modifier when spotter has clear LOS or when indirect basis is NARC', () => {
      const clearSpotterGrid = makeGridWithOverrides(5, {
        '0,-1': { elevation: 4 },
      });
      const attacker = makeAdaptedMech(
        'p1',
        GameSide.Player,
        { q: 0, r: 0 },
        Facing.North,
        [LRM_10],
      );
      const spotter = makeAdaptedMech(
        'spotter',
        GameSide.Player,
        { q: 2, r: -2 },
        Facing.Southwest,
        [MEDIUM_LASER],
      );
      const target = makeAdaptedMech(
        'e1',
        GameSide.Opponent,
        { q: 0, r: -2 },
        Facing.South,
        [MEDIUM_LASER],
      );
      const clearSpotterSession = sessionOf(
        clearSpotterGrid,
        [attacker, spotter],
        [target],
      );

      const { shotContext: clearSpotterShot } = runShotContext({
        state: clearSpotterSession.getSession().currentState,
        grid: clearSpotterGrid,
        attackerId: 'p1',
        targetId: 'e1',
        weapon: LRM_10,
      });

      expect(clearSpotterShot).toBeDefined();
      expect(clearSpotterShot!.declaredAttack.toHitNumber).toBe(10);
      expect(
        clearSpotterShot!.declaredAttack.modifiers.some(
          (modifier) => modifier.name === 'Intervening Terrain',
        ),
      ).toBe(false);

      // NARC indirect fire (no spotter): intervening woods/hill on attacker LOS do not add Intervening Terrain.
      const narcGrid = makeGridWithOverrides(5, {
        '0,-1': { elevation: 4, terrain: TerrainType.LightWoods },
      });
      const narcBase = sessionOf(narcGrid, [attacker], [target]).getSession()
        .currentState;
      const narcState: IGameState = {
        ...narcBase,
        units: {
          ...narcBase.units,
          e1: {
            ...narcBase.units.e1!,
            narcedBy: [GameSide.Player],
          },
        },
      };

      const { shotContext: narcShot } = runShotContext({
        state: narcState,
        grid: narcGrid,
        attackerId: 'p1',
        targetId: 'e1',
        weapon: LRM_10,
      });

      expect(narcShot).toBeDefined();
      expect(narcShot!.indirectFireResolution?.basis).toBe('narc');
      expect(narcShot!.declaredAttack.toHitNumber).toBe(10);
      expect(
        narcShot!.declaredAttack.modifiers.some(
          (modifier) => modifier.name === 'Intervening Terrain',
        ),
      ).toBe(false);
    });

    it('does not leak spotter damageableCoverProvider onto target cover resolution during indirect fire', () => {
      // Attacker (0,0) -> Target (0,-2) is blocked by level-4 hill at (0,-1).
      // Target (0,-2) stands in depth-1 water (targetPartialCover === true).
      // Spotter (2,-2) -> Target (0,-2) passes through a level-1 building at (1,-2),
      // which creates a target-side damageableCoverProvider on spotter LOS only.
      const buildingTerrain = terrainStringFromFeatures([
        {
          type: TerrainType.Building,
          level: 1,
          buildingId: 'spotter-bldg',
          constructionFactor: 15,
        },
      ]);
      const grid = makeGridWithOverrides(5, {
        '0,-1': { elevation: 4 },
        '0,-2': { terrain: TerrainType.Water },
        // Both stand in the water, so the building tops out at their height.
        '1,-2': { terrain: buildingTerrain, elevation: -1 },
        '2,-2': { terrain: TerrainType.Water },
      });
      const attacker = makeAdaptedMech(
        'p1',
        GameSide.Player,
        { q: 0, r: 0 },
        Facing.North,
        [LRM_10],
      );
      const spotter = makeAdaptedMech(
        'spotter',
        GameSide.Player,
        { q: 2, r: -2 },
        Facing.Southwest,
        [MEDIUM_LASER],
      );
      const target = makeAdaptedMech(
        'e1',
        GameSide.Opponent,
        { q: 0, r: -2 },
        Facing.South,
        [MEDIUM_LASER],
      );
      const state = sessionOf(grid, [attacker, spotter], [target]).getSession()
        .currentState;

      const { shotContext } = runShotContext({
        state,
        grid,
        attackerId: 'p1',
        targetId: 'e1',
        weapon: LRM_10,
      });

      expect(shotContext).toBeDefined();
      expect(shotContext!.targetPartialCover).toBe(true);
      expect(shotContext!.damageableCoverProvider).toBeUndefined();
    });
  });

  describe('A8d (LOS) — grounded DropShips block direct, indirect spotter, and PLAYTEST_3 C3 spotter LOS', () => {
    it('blocks direct LOS through a grounded DropShip, matching InteractiveSession, while airborne/destroyed DropShips do not block', () => {
      const grid = makeGridWithOverrides(4, {});
      const attacker = makeAdaptedMech(
        'p1',
        GameSide.Player,
        { q: 0, r: 0 },
        Facing.North,
      );
      const target = makeAdaptedMech(
        'e1',
        GameSide.Opponent,
        { q: 0, r: -2 },
        Facing.South,
      );
      const groundedDropShip = makeAdaptedAero(
        'ds-1',
        GameSide.Opponent,
        { q: 0, r: -1 },
        Facing.South,
        0,
        UnitType.DROPSHIP,
      );
      const session = sessionOf(grid, [attacker], [target, groundedDropShip]);

      const groundedState = session.getSession().currentState;
      const events: IGameEvent[] = [];
      const { shotContext: blockedShot } = runShotContext({
        state: groundedState,
        grid,
        attackerId: 'p1',
        targetId: 'e1',
        events,
      });

      session.applyAttack('p1', 'e1', [MEDIUM_LASER.id]);
      const liveInvalid = [...session.getSession().events]
        .reverse()
        .find((event) => event.type === GameEventType.AttackInvalid);

      expect(liveInvalid?.payload).toMatchObject({ reason: 'NoLineOfSight' });
      expect(blockedShot).toBeUndefined();
      expect(events).toHaveLength(1);
      expect(events[0]!.type).toBe(GameEventType.AttackInvalid);
      expect((events[0]!.payload as IAttackInvalidPayload).reason).toBe(
        'NoLineOfSight',
      );

      // Airborne DropShip does NOT block LOS.
      const airborneState: IGameState = {
        ...groundedState,
        units: {
          ...groundedState.units,
          'ds-1': {
            ...groundedState.units['ds-1']!,
            isAirborne: true,
            combatState: makeAeroCombatState(2),
          },
        },
      };
      const { shotContext: airborneShot } = runShotContext({
        state: airborneState,
        grid,
        attackerId: 'p1',
        targetId: 'e1',
      });
      expect(airborneShot).toBeDefined();
      expect(airborneShot!.declaredAttack.toHitNumber).toBe(4);

      // Destroyed DropShip does NOT block LOS.
      const destroyedState: IGameState = {
        ...groundedState,
        units: {
          ...groundedState.units,
          'ds-1': {
            ...groundedState.units['ds-1']!,
            destroyed: true,
          },
        },
      };
      const { shotContext: destroyedShot } = runShotContext({
        state: destroyedState,
        grid,
        attackerId: 'p1',
        targetId: 'e1',
      });
      expect(destroyedShot).toBeDefined();
      expect(destroyedShot!.declaredAttack.toHitNumber).toBe(4);
    });

    it('uses grounded DropShip occupancy for indirect-fire spotter LOS too', () => {
      // Attacker (0,0) -> Target (0,-4) blocked by grounded DropShip ds-direct at (0,-2).
      // Spotter (4,-4) -> Target (0,-4) blocked by grounded DropShip ds-spot at (2,-4).
      const grid = makeGridWithOverrides(5, {});
      const attacker = makeAdaptedMech(
        'p1',
        GameSide.Player,
        { q: 0, r: 0 },
        Facing.North,
        [LRM_10],
      );
      const spotter = makeAdaptedMech(
        'spotter',
        GameSide.Player,
        { q: 4, r: -4 },
        Facing.Southwest,
        [MEDIUM_LASER],
      );
      const target = makeAdaptedMech(
        'e1',
        GameSide.Opponent,
        { q: 0, r: -4 },
        Facing.South,
      );
      const dsDirect = makeAdaptedAero(
        'ds-direct',
        GameSide.Opponent,
        { q: 0, r: -2 },
        Facing.South,
        0,
        UnitType.DROPSHIP,
      );
      const dsSpot = makeAdaptedAero(
        'ds-spot',
        GameSide.Opponent,
        { q: 2, r: -4 },
        Facing.South,
        0,
        UnitType.DROPSHIP,
      );
      const blockedBothState = sessionOf(
        grid,
        [attacker, spotter],
        [target, dsDirect, dsSpot],
      ).getSession().currentState;

      const blockedEvents: IGameEvent[] = [];
      const blockedResult = validateLineOfSightForAttack({
        currentState: blockedBothState,
        events: blockedEvents,
        gameId: 'sim-dropship-indirect',
        grid,
        unitId: 'p1',
        targetId: 'e1',
        weaponId: LRM_10.id,
        attackerPosition: { q: 0, r: 0 },
        targetPosition: { q: 0, r: -4 },
      });
      expect(blockedResult.permitted).toBe(false);
      expect(blockedEvents).toHaveLength(1);
      expect((blockedEvents[0]!.payload as IAttackInvalidPayload).reason).toBe(
        'NoLineOfSight',
      );

      // Removing spotter's DropShip blocker permits indirect fire over ds-direct.
      const spotterClearState: IGameState = {
        ...blockedBothState,
        units: {
          ...blockedBothState.units,
          'ds-spot': {
            ...blockedBothState.units['ds-spot']!,
            combatState: makeAeroCombatState(3),
            isAirborne: true,
          },
        },
      };
      const clearResult = validateLineOfSightForAttack({
        currentState: spotterClearState,
        events: [],
        gameId: 'sim-dropship-indirect',
        grid,
        unitId: 'p1',
        targetId: 'e1',
        weaponId: LRM_10.id,
        attackerPosition: { q: 0, r: 0 },
        targetPosition: { q: 0, r: -4 },
      });
      expect(clearResult.permitted).toBe(true);
      expect(clearResult.indirectFireResolution?.isIndirect).toBe(true);
      expect(clearResult.indirectFireResolution?.spotterId).toBe('spotter');
    });

    it('denies PLAYTEST_3 C3 spotter range sharing when a grounded DropShip blocks the C3 spotter LOS', () => {
      // Attacker (0,0) has clear direct LOS to Target (5,0) (medium range for Medium Laser -> +2).
      // C3 Spotter (5,-3) is 3 hexes (short range) from Target (5,0), with the (6,-2) footprint crossing only the spotter line.
      const grid = makeGridWithOverrides(6, {});
      const attacker = makeAdaptedMech(
        'p1',
        GameSide.Player,
        { q: 0, r: 0 },
        Facing.Northeast,
      );
      const spotter = makeAdaptedMech(
        'c3-spotter',
        GameSide.Player,
        { q: 5, r: -3 },
        Facing.South,
      );
      const target = makeAdaptedMech(
        'e1',
        GameSide.Opponent,
        { q: 5, r: 0 },
        Facing.Southwest,
      );
      const dsBlocker = makeAdaptedAero(
        'ds-c3',
        GameSide.Opponent,
        { q: 6, r: -2 },
        Facing.South,
        0,
        UnitType.DROPSHIP,
      );
      const baseState = sessionOf(
        grid,
        [attacker, spotter],
        [target, dsBlocker],
      ).getSession().currentState;

      const network = createC3MasterSlaveNetwork('c3-ds-test', [
        createC3Unit({
          entityId: 'p1',
          teamId: GameSide.Player,
          role: 'master',
          position: { q: 0, r: 0 },
        }),
        createC3Unit({
          entityId: 'c3-spotter',
          teamId: GameSide.Player,
          role: 'slave',
          position: { q: 5, r: -3 },
        }),
      ]);
      expect(network).not.toBeNull();

      const blockedC3State: IGameState = {
        ...baseState,
        c3Network: addC3Network(createEmptyC3State(), network!),
      };
      const { shotContext: blockedC3Shot } = runShotContext({
        state: blockedC3State,
        grid,
        attackerId: 'p1',
        targetId: 'e1',
        optionalRules: ['PLAYTEST_3'],
      });
      // Medium range (+2) -> TN 6 because grounded DropShip blocks C3 spotter LOS under PLAYTEST_3.
      expect(blockedC3Shot).toBeDefined();
      expect(blockedC3Shot!.declaredAttack.toHitNumber).toBe(6);
      expect(
        blockedC3Shot!.declaredAttack.modifiers.some(
          (modifier) => modifier.name === 'C3 Network',
        ),
      ).toBe(false);

      // Lifting the DropShip airborne restores C3 spotter LOS -> short range (+0) -> TN 4.
      const airborneC3State: IGameState = {
        ...blockedC3State,
        units: {
          ...blockedC3State.units,
          'ds-c3': {
            ...blockedC3State.units['ds-c3']!,
            combatState: makeAeroCombatState(2),
            isAirborne: true,
          },
        },
      };
      const { shotContext: airborneC3Shot } = runShotContext({
        state: airborneC3State,
        grid,
        attackerId: 'p1',
        targetId: 'e1',
        optionalRules: ['PLAYTEST_3'],
      });
      expect(airborneC3Shot).toBeDefined();
      expect(airborneC3Shot!.declaredAttack.toHitNumber).toBe(4);
      expect(airborneC3Shot!.declaredAttack.modifiers).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'C3 Network', value: 0 }),
        ]),
      );
    });
  });

  describe('A8d (altitude vs minimum range) — airborne aerospace suppresses minimum range and adds its altitude to the range', () => {
    // Range = 3 hexes + 2 x altitude; LRM-10 brackets are 7/14/21.
    // Target number = 4 gunnery + range bracket + 1 nose-on.
    it.each([
      { altitude: 1, range: 5, bracket: 'short', expectedTn: 5 }, // 4+0+1
      { altitude: 5, range: 13, bracket: 'medium', expectedTn: 7 }, // 4+2+1
      { altitude: 8, range: 19, bracket: 'long', expectedTn: 9 }, // 4+4+1
    ])(
      'suppresses LRM minimum range and reaches altitude $altitude at $bracket range, matching InteractiveSession',
      ({ altitude, range, expectedTn }) => {
        const grid = makeGridWithOverrides(5, {});
        const attacker = makeAdaptedMech(
          'p1',
          GameSide.Player,
          { q: 0, r: 0 },
          Facing.Northeast,
          [LRM_10],
        );
        const aeroTarget = makeAdaptedAero(
          'aero-1',
          GameSide.Opponent,
          { q: 3, r: 0 },
          Facing.Southwest,
          altitude,
        );
        const session = sessionOf(grid, [attacker], [aeroTarget]);

        const { shotContext } = runShotContext({
          state: session.getSession().currentState,
          grid,
          attackerId: 'p1',
          targetId: 'aero-1',
          weapon: LRM_10,
        });
        session.applyAttack('p1', 'aero-1', [LRM_10.id]);
        const liveDeclared = declaredAttackPayload(session);

        expect(shotContext).toBeDefined();
        const { units } = session.getSession().currentState;
        expect(weaponAttackDistance(units.p1!, units['aero-1']!)).toBe(range);
        expect(shotContext!.declaredAttack.toHitNumber).toBe(expectedTn);
        expect(shotContext!.declaredAttack.toHitNumber).toBe(
          liveDeclared.toHitNumber,
        );
        expect(shotContext!.declaredAttack.modifiers).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              name: 'Aircraft',
              value: 1,
              source: 'other',
            }),
          ]),
        );
        expect(
          shotContext!.declaredAttack.modifiers.some(
            (modifier) => modifier.name === 'Minimum Range',
          ),
        ).toBe(false);
      },
    );

    it('keeps LRM minimum range (+4 at range 3) and omits the Aircraft line against a grounded aerospace target (altitude 0), matching InteractiveSession', () => {
      const grid = makeGridWithOverrides(5, {});
      const attacker = makeAdaptedMech(
        'p1',
        GameSide.Player,
        { q: 0, r: 0 },
        Facing.Northeast,
        [LRM_10],
      );
      const groundedAero = makeAdaptedAero(
        'aero-0',
        GameSide.Opponent,
        { q: 3, r: 0 },
        Facing.Southwest,
        0,
      );
      const session = sessionOf(grid, [attacker], [groundedAero]);

      const { shotContext } = runShotContext({
        state: session.getSession().currentState,
        grid,
        attackerId: 'p1',
        targetId: 'aero-0',
        weapon: LRM_10,
      });
      session.applyAttack('p1', 'aero-0', [LRM_10.id]);
      const liveDeclared = declaredAttackPayload(session);

      // Gunnery 4 + Minimum Range 4 (min 6 - dist 3 + 1) = 8; no aircraft line.
      expect(shotContext).toBeDefined();
      expect(shotContext!.declaredAttack.toHitNumber).toBe(8);
      expect(shotContext!.declaredAttack.toHitNumber).toBe(
        liveDeclared.toHitNumber,
      );
      expect(shotContext!.declaredAttack.modifiers).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'Minimum Range', value: 4 }),
        ]),
      );
      expect(
        shotContext!.declaredAttack.modifiers.some(
          (modifier) => modifier.name === 'Aircraft',
        ),
      ).toBe(false);
    });

    it('rejects indirect fire against an airborne aerospace target even when a friendly spotter has LOS', () => {
      const grid = makeGridWithOverrides(5, {
        '0,-1': { elevation: 4 },
      });
      const attacker = makeAdaptedMech(
        'p1',
        GameSide.Player,
        { q: 0, r: 0 },
        Facing.North,
        [LRM_10],
      );
      const spotter = makeAdaptedMech(
        'spotter',
        GameSide.Player,
        { q: 2, r: -2 },
        Facing.Southwest,
        [MEDIUM_LASER],
      );
      const airborneAero = makeAdaptedAero(
        'aero-air',
        GameSide.Opponent,
        { q: 0, r: -2 },
        Facing.South,
        3,
      );
      const state = sessionOf(
        grid,
        [attacker, spotter],
        [airborneAero],
      ).getSession().currentState;

      const events: IGameEvent[] = [];
      const { shotContext } = runShotContext({
        state,
        grid,
        attackerId: 'p1',
        targetId: 'aero-air',
        weapon: LRM_10,
        events,
      });

      expect(shotContext).toBeUndefined();
      expect(events).toHaveLength(1);
      expect(events[0]!.payload).toMatchObject({
        reason: 'NoLineOfSight',
        details: INDIRECT_FIRE_AIRBORNE_TARGET_REJECTION,
      });
    });

    it('suppresses LRM minimum range when the attacker is an airborne aerospace unit (air-to-ground), matching InteractiveSession', () => {
      const grid = makeGridWithOverrides(5, {});
      const airborneAttacker = makeAdaptedAero(
        'p-aero',
        GameSide.Player,
        { q: 0, r: 0 },
        Facing.Northeast,
        2,
      );
      const groundTarget = makeAdaptedMech(
        'e1',
        GameSide.Opponent,
        { q: 3, r: 0 },
        Facing.Southwest,
      );
      // It flew southeast from its own hex, over the target and one beyond.
      const flightPath = [0, 1, 2, 3, 4].map((q) => ({ q, r: 0 }));
      const session = sessionOf(
        grid,
        [{ ...airborneAttacker, weapons: [LRM_10] }],
        [groundTarget],
        {
          moves: {
            'p-aero': {
              to: { q: 4, r: 0 },
              facing: Facing.Southeast,
              flightPath,
            },
          },
        },
      );

      const { currentState } = session.getSession();

      // The runner shows a striking aircraft one hex short of its target.
      const { shotContext } = runShotContext({
        state: {
          ...currentState,
          units: unitsPassing(currentState.units, 'p-aero', 'e1'),
        },
        grid,
        attackerId: 'p-aero',
        targetId: 'e1',
        weapon: LRM_10,
      });
      session.applyAttack('p-aero', 'e1', [LRM_10.id]);
      const liveDeclared = declaredAttackPayload(session);

      // 4 gunnery + 2 strike; range 1, inside the LRM minimum range of 6.
      expect(shotContext).toBeDefined();
      expect(shotContext!.declaredAttack.toHitNumber).toBe(6);
      expect(liveDeclared.toHitNumber).toBe(6);
      expect(shotContext!.declaredAttack.modifiers).toContainEqual(
        expect.objectContaining({ name: 'Attack from the air', value: 2 }),
      );
      expect(
        shotContext!.declaredAttack.modifiers.some(
          (modifier) => modifier.name === 'Minimum Range',
        ),
      ).toBe(false);
    });
  });
});
