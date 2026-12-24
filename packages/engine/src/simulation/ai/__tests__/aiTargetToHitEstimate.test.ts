/**
 * Focused tests for single-owner AI ranged target-estimate scoring and
 * fire-coordination parity (`AITargetToHitEstimate.estimateAIAttackToHit`,
 * `AttackAITargetScoring.scoreTarget`, `AIFireCoordinator.expectedDamage` /
 * `coordinateFire`, `AILancePlanner.planTurn`, `BotPlayer.playAttackPhase`,
 * and `AIUnitProjection.projectAIUnit`).
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`
 * = `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `megamek/src/megamek/client/bot/princess/WeaponFireInfo.java:415-418,1084-1086,1112`
 * - `megamek/src/megamek/client/bot/princess/FireControl.java:363-375,897-902,1042-1047`
 * - `megamek/src/megamek/common/PartialCover.java:59-64,83-93`
 * - `megamek/src/megamek/common/LosEffects.java:717,1771-1781`
 * - `megamek/src/megamek/common/actions/compute/ComputeTerrainMods.java:154-155,283-291`
 * - `megamek/src/megamek/common/actions/compute/ComputeAttackerToHitMods.java:423-451`
 */

import { describe, expect, it } from '@jest/globals';

import type { IHex, IHexGrid, IUnitGameState } from '@/types/gameplay';

import {
  Facing,
  GameEventType,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import { createVehicleCombatState } from '@/utils/gameplay/vehicleDamage';

import type { IAILanceContext } from '../AILancePlanner';
import type {
  IAIStructureState,
  IAIUnitState,
  IBotBehavior,
  IWeapon,
} from '../types';

import { SeededRandom } from '../../core/SeededRandom';
import { createMinimalUnitState } from '../../runner/SimulationRunnerSupport';
import { coordinateFire, expectedDamage } from '../AIFireCoordinator';
import { planTurn } from '../AILancePlanner';
import { estimateAIAttackToHit } from '../AITargetToHitEstimate';
import { buildThreatMap } from '../AIThreatMap';
import { projectAIUnit } from '../AIUnitProjection';
import { AttackAI, scoreTarget } from '../AttackAI';
import { BotPlayer } from '../BotPlayer';

function makeWeapon(overrides: Partial<IWeapon> & { id: string }): IWeapon {
  return {
    name: overrides.id,
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
    damage: 5,
    heat: 3,
    minRange: 0,
    ammoPerTon: -1,
    destroyed: false,
    ...overrides,
  };
}

function makeGrid(
  radius: number,
  overrides: Readonly<
    Record<string, Partial<Pick<IHex, 'elevation' | 'terrain'>>>
  > = {},
): IHexGrid {
  const hexes = new Map<string, IHex>();
  for (let q = -radius; q <= radius; q++) {
    for (let r = -radius; r <= radius; r++) {
      if (Math.abs(q + r) > radius) continue;
      const key = `${q},${r}`;
      const patch = overrides[key];
      hexes.set(key, {
        coord: { q, r },
        occupantId: null,
        terrain: patch?.terrain ?? 'clear',
        elevation: patch?.elevation ?? 0,
      });
    }
  }
  return { config: { radius }, hexes };
}

function makeDurability(total: number): IAIStructureState {
  const armor = Math.ceil(total / 2);
  const internal = total - armor;
  return {
    armorByLocation: { center_torso: armor },
    armorMaxByLocation: { center_torso: armor },
    internalByLocation: { center_torso: internal },
    internalMaxByLocation: { center_torso: internal },
  };
}

function makeUnit(
  overrides: Partial<IAIUnitState> & { unitId: string },
): IAIUnitState {
  return {
    position: { q: 0, r: 0 },
    facing: Facing.South,
    heat: 0,
    weapons: [makeWeapon({ id: 'ml-1', name: 'Medium Laser' })],
    ammo: {},
    destroyed: false,
    gunnery: 4,
    movementType: MovementType.Stationary,
    hexesMoved: 0,
    unitType: 'BattleMech',
    ...overrides,
  };
}

const ELITE_BEHAVIOR: IBotBehavior = {
  retreatThreshold: 0.3,
  retreatEdge: 'nearest',
  safeHeatThreshold: 13,
  tier: 'Elite',
};

describe('Single-owner AI ranged target-estimate parity', () => {
  it.each<[string, number]>([
    ['energy', 3],
    ['missile', 5],
  ])(
    'uses the actual mount category for the %s Gunnery Specialist',
    (category, expected) => {
      const weapon = makeWeapon({ id: 'ml-1', name: 'Medium Laser' });
      const attacker = projectAIUnit(
        {
          ...createMinimalUnitState('shooter', GameSide.Player, { q: 0, r: 0 }),
          abilities: ['specialist'],
          designatedWeaponCategory: category,
        },
        [weapon],
        4,
        {},
      );
      const target = makeUnit({ unitId: 'target', position: { q: 0, r: 2 } });
      expect(
        estimateAIAttackToHit(attacker, target, { weapon }).finalToHit,
      ).toBe(expected);
    },
  );

  it('applies Forest Ranger to a walking target only in its own woods', () => {
    const attacker = makeUnit({ unitId: 'a' });
    const target = projectAIUnit(
      {
        ...createMinimalUnitState('t', GameSide.Opponent, { q: 0, r: 2 }),
        movementThisTurn: MovementType.Walk,
        hexesMovedThisTurn: 1,
        abilities: ['tm_forest_ranger'],
      },
      [],
      4,
      {},
    );
    const grid = makeGrid(4, { '0,2': { terrain: 'light_woods' } });
    expect(estimateAIAttackToHit(attacker, target, { grid }).finalToHit).toBe(
      6,
    );
    expect(
      estimateAIAttackToHit(attacker, target, { grid: makeGrid(4) }).finalToHit,
    ).toBe(4);
  });

  it('checks each VTOL against the roof in its own hex for Shaky Stick', () => {
    const aircraft = (id: string, r: number) =>
      projectAIUnit(
        {
          ...createMinimalUnitState(
            id,
            r ? GameSide.Opponent : GameSide.Player,
            { q: 0, r },
          ),
          unitType: 'VTOL',
          abilities: ['shaky_stick'],
          combatState: {
            kind: 'vehicle',
            state: {
              ...createVehicleCombatState({
                unitId: id,
                motionType: GroundMotionType.VTOL,
                originalCruiseMP: 4,
                armor: {},
                structure: {},
              }),
              altitude: 2,
            },
          },
        },
        [makeWeapon({ id: 'laser', name: 'Medium Laser' })],
        4,
        {},
      );
    const shooter = aircraft('shooter', 0);
    const target = aircraft('target', 2);
    const roof = { terrain: JSON.stringify([{ type: 'building', level: 2 }]) };
    const estimate = (grid: IHexGrid) =>
      estimateAIAttackToHit(shooter, target, { grid }).finalToHit;
    // Hover adds +1 TMM until the target rests on its own roof.
    // MegaMek 48fcb2f64, Compute.java:3049-3053, Entity.java:14126-14146.
    expect(estimate(makeGrid(4))).toBe(5);
    expect(estimate(makeGrid(4, { '0,0': roof }))).toBe(6);
    expect(estimate(makeGrid(4, { '0,0': roof, '0,2': roof }))).toBe(4);
  });
  describe('cover, hull-down, and BattleMech pilot wounds via projectAIUnit', () => {
    it('flips live scoreTarget and BotPlayer.playAttackPhase from hull-down covered target to open target', () => {
      const grid = makeGrid(6, { '1,0': { elevation: 1 } });
      const attackerWeapon = makeWeapon({
        id: 'ml-p1',
        name: 'Medium Laser',
        damage: 5,
      });
      const coveredWeapon = makeWeapon({
        id: 'ml-cov',
        name: 'Medium Laser',
        damage: 6,
      });
      const openWeapon = makeWeapon({
        id: 'ml-open',
        name: 'Medium Laser',
        damage: 5,
      });

      const attackerUnit: IUnitGameState = {
        ...createMinimalUnitState('player-1', GameSide.Player, { q: 0, r: 0 }),
        facing: Facing.Southeast,
        unitType: 'BattleMech',
        pilotWounds: 2,
      };
      const coveredUnit: IUnitGameState = {
        ...createMinimalUnitState('opp-covered', GameSide.Opponent, {
          q: 2,
          r: 0,
        }),
        unitType: 'BattleMech',
        hullDown: true,
      };
      const openUnit: IUnitGameState = {
        ...createMinimalUnitState('opp-open', GameSide.Opponent, {
          q: 0,
          r: 2,
        }),
        unitType: 'BattleMech',
      };

      const aiAttacker = projectAIUnit(attackerUnit, [attackerWeapon], 4, {});
      const aiCovered = projectAIUnit(coveredUnit, [coveredWeapon], 4, {});
      const aiOpen = projectAIUnit(openUnit, [openWeapon], 4, {});

      // With grid: opp-covered has Hull-Down (+2) + Pilot Wounds (+2) => TN 8 (linear 1/3 -> 0.5).
      // opp-open has Pilot Wounds (+2) => TN 6 (linear 1/2 -> 0.625).
      const coveredScore = scoreTarget(aiAttacker, aiCovered, undefined, {
        grid,
      });
      const openScore = scoreTarget(aiAttacker, aiOpen, undefined, { grid });

      expect(coveredScore).toBeCloseTo(0.5, 6);
      expect(openScore).toBeCloseTo(0.625, 6);
      expect(openScore).toBeGreaterThan(coveredScore);

      const bot = new BotPlayer(new SeededRandom(42));
      const event = bot.playAttackPhase(
        aiAttacker,
        [aiCovered, aiOpen],
        undefined,
        grid,
      );
      expect(event).not.toBeNull();
      expect(event?.payload.targetId).toBe('opp-open');
    });

    it('gates pilot wounds through stateHydration (BattleMech applies, vehicle ignores)', () => {
      const attackerWeapon = makeWeapon({
        id: 'ml-p1',
        name: 'Medium Laser',
        damage: 5,
      });
      const closeWeapon = makeWeapon({
        id: 'ml-c',
        name: 'Medium Laser',
        damage: 10,
      });
      const midWeapon = makeWeapon({
        id: 'ml-m',
        name: 'Medium Laser',
        damage: 14,
      });

      const mechUnit: IUnitGameState = {
        ...createMinimalUnitState('mech-1', GameSide.Player, { q: 0, r: 0 }),
        unitType: 'BattleMech',
        pilotWounds: 2,
      };
      const vehicleUnit: IUnitGameState = {
        ...createMinimalUnitState('tank-1', GameSide.Player, { q: 0, r: 0 }),
        unitType: 'Combat Vehicle',
        pilotWounds: 2,
        combatState: {
          kind: 'vehicle',
          state: createVehicleCombatState({
            unitId: 'tank-1',
            motionType: GroundMotionType.TRACKED,
            originalCruiseMP: 4,
            armor: {},
            structure: {},
            turretType: TurretType.SINGLE,
          }),
        },
      };
      const closeTarget = projectAIUnit(
        createMinimalUnitState('opp-close', GameSide.Opponent, { q: 0, r: 2 }),
        [closeWeapon],
        4,
        {},
      );
      const midTarget = projectAIUnit(
        createMinimalUnitState('opp-mid', GameSide.Opponent, { q: 0, r: 5 }),
        [midWeapon],
        4,
        {},
      );

      const aiMech = projectAIUnit(mechUnit, [attackerWeapon], 4, {});
      const aiTank = projectAIUnit(vehicleUnit, [attackerWeapon], 4, {});

      // BattleMech with 2 pilot wounds: close TN 6 (1.25) > mid TN 8 (3.5 / 3).
      expect(scoreTarget(aiMech, closeTarget)).toBeCloseTo(1.25, 6);
      expect(scoreTarget(aiMech, midTarget)).toBeCloseTo(3.5 / 3, 6);
      expect(scoreTarget(aiMech, closeTarget)).toBeGreaterThan(
        scoreTarget(aiMech, midTarget),
      );

      // Combat vehicle ignores BattleMech pilotWounds: close TN 4 (5/3) < mid TN 6 (1.75).
      expect(scoreTarget(aiTank, closeTarget)).toBeCloseTo(5 / 3, 6);
      expect(scoreTarget(aiTank, midTarget)).toBeCloseTo(1.75, 6);
      expect(scoreTarget(aiTank, midTarget)).toBeGreaterThan(
        scoreTarget(aiTank, closeTarget),
      );
    });

    it('enforces Mek-only standing cover eligibility for non-Mek and prone targets behind elevation +1', () => {
      const grid = makeGrid(6, { '1,0': { elevation: 1 } });
      const attacker = projectAIUnit(
        createMinimalUnitState('p1', GameSide.Player, { q: 0, r: 0 }),
        [makeWeapon({ id: 'ml', name: 'Medium Laser' })],
        4,
        {},
      );
      const standingMech = projectAIUnit(
        {
          ...createMinimalUnitState('t-mech', GameSide.Opponent, {
            q: 2,
            r: 0,
          }),
          unitType: 'BattleMech',
          hullDown: true,
        },
        [makeWeapon({ id: 't-ml', name: 'Medium Laser', damage: 5 })],
        4,
        {},
      );
      const vehicleTarget = projectAIUnit(
        {
          ...createMinimalUnitState('t-tank', GameSide.Opponent, {
            q: 2,
            r: 0,
          }),
          unitType: 'Combat Vehicle',
          hullDown: true,
          combatState: {
            kind: 'vehicle',
            state: createVehicleCombatState({
              unitId: 't-tank',
              motionType: GroundMotionType.TRACKED,
              originalCruiseMP: 4,
              armor: {},
              structure: {},
              turretType: TurretType.SINGLE,
            }),
          },
        },
        [makeWeapon({ id: 't-ml', name: 'Medium Laser', damage: 5 })],
        4,
        {},
      );
      const proneMech = projectAIUnit(
        {
          ...createMinimalUnitState('t-prone', GameSide.Opponent, {
            q: 2,
            r: 0,
          }),
          unitType: 'BattleMech',
          prone: true,
          hullDown: true,
        },
        [makeWeapon({ id: 't-ml', name: 'Medium Laser', damage: 5 })],
        4,
        {},
      );

      // Standing Mek behind elev +1 + hullDown: TN 4 + 2 = 6 -> 1.25 * 0.5 = 0.625.
      expect(
        scoreTarget(attacker, standingMech, undefined, { grid }),
      ).toBeCloseTo(0.625, 6);
      // Tank is ineligible for Mek partial cover/hull-down: TN 4 -> 1.25 * 8/12.
      expect(
        scoreTarget(attacker, vehicleTarget, undefined, { grid }),
      ).toBeCloseTo(1.25 * (8 / 12), 6);
      // Prone Mek gets +1 prone at range 2, NO partial cover or hull-down: TN 5 -> 1.25 * 7/12.
      expect(scoreTarget(attacker, proneMech, undefined, { grid })).toBeCloseTo(
        1.25 * (7 / 12),
        6,
      );
      // Shallow override of prone on a projected standing Mek also revokes cover eligibility.
      expect(
        scoreTarget(attacker, { ...standingMech, prone: true }, undefined, {
          grid,
        }),
      ).toBeCloseTo(1.25 * (7 / 12), 6);
    });
  });

  describe('board LOS, intervening/target woods, and legal indirect fire preservation', () => {
    it('zeroes direct-fire LOS-blocked targets while preserving range-reach valid targets and RNG draw cadence', () => {
      const grid = makeGrid(6, { '1,0': { elevation: 2 } });
      const attacker = makeUnit({
        unitId: 'p1',
        position: { q: 0, r: 0 },
        facing: Facing.Southeast,
        weapons: [makeWeapon({ id: 'ml-1', name: 'Medium Laser', damage: 5 })],
      });
      const blocked = makeUnit({
        unitId: 'opp-blocked',
        position: { q: 2, r: 0 },
        weapons: [makeWeapon({ id: 'ppc', name: 'PPC', damage: 10 })],
      });
      const open = makeUnit({
        unitId: 'opp-open',
        position: { q: 0, r: 2 },
        weapons: [makeWeapon({ id: 'ml', name: 'Medium Laser', damage: 5 })],
      });

      const attackAI = new AttackAI();
      expect(
        attackAI
          .getValidTargets(attacker, [blocked, open])
          .map((u) => u.unitId),
      ).toEqual(['opp-blocked', 'opp-open']);

      expect(scoreTarget(attacker, blocked, undefined, { grid })).toBe(0);
      expect(scoreTarget(attacker, open, undefined, { grid })).toBeGreaterThan(
        0,
      );

      const bot = new BotPlayer(new SeededRandom(7));
      const evt = bot.playAttackPhase(
        attacker,
        [blocked, open],
        undefined,
        grid,
      );
      expect(evt?.payload.targetId).toBe('opp-open');

      // Single-target 1v1 SeededRandom draw cadence stays exact (1 draw per selectTarget).
      const rngWithGrid = new SeededRandom(99);
      const rngWithoutGrid = new SeededRandom(99);
      attackAI.selectTarget([blocked], rngWithGrid, attacker, undefined, {
        grid,
      });
      attackAI.selectTarget([blocked], rngWithoutGrid, attacker);
      expect(rngWithGrid.next()).toBe(rngWithoutGrid.next());
    });

    it('does not exclude legal indirect-fire weapons when direct LOS is blocked, while zeroing direct weapons', () => {
      const grid = makeGrid(12, { '1,0': { elevation: 3 } });
      const lrm20 = makeWeapon({
        id: 'lrm-20',
        name: 'LRM-20',
        shortRange: 7,
        mediumRange: 14,
        longRange: 21,
        minRange: 6,
        damage: 20,
        heat: 6,
        ammoPerTon: 6,
      });
      const ml = makeWeapon({
        id: 'ml-1',
        name: 'Medium Laser',
        damage: 5,
      });
      const attacker = makeUnit({
        unitId: 'lrm-boat',
        position: { q: 0, r: 0 },
        facing: Facing.Southeast,
        weapons: [ml, lrm20],
        ammo: { 'lrm-20': 6 },
      });
      const blockedTarget = makeUnit({
        unitId: 'opp-behind-hill',
        position: { q: 7, r: 0 },
        weapons: [makeWeapon({ id: 'ml', name: 'Medium Laser', damage: 5 })],
      });

      // Distance 7 = LRM-20 Short (+0) + Indirect Fire (+1) => TN 5 => linear 7/12.
      const estimate = estimateAIAttackToHit(attacker, blockedTarget, { grid });
      expect(estimate.hasLOS).toBe(false);
      expect(estimate.usesIndirectFire).toBe(true);
      expect(estimate.finalToHit).toBe(5);
      expect(
        scoreTarget(attacker, blockedTarget, undefined, { grid }),
      ).toBeCloseTo(1.25 * (7 / 12), 6);
      // Medium Laser contributes 0 (no direct LOS); LRM-20 contributes 20 * 7/12.
      expect(expectedDamage(attacker, blockedTarget, { grid })).toBeCloseTo(
        20 * (7 / 12),
        6,
      );

      // Coordinated LRM-20 assignment is also preserved (never falsely rejected).
      const plan = planTurn([attacker], [blockedTarget], undefined, { grid });
      const bot = new BotPlayer(new SeededRandom(11), ELITE_BEHAVIOR);
      const evt = bot.playAttackPhase(
        attacker,
        [blockedTarget],
        { plan, lancemates: [attacker] },
        grid,
      );
      expect(evt?.payload.targetId).toBe('opp-behind-hill');
      expect(evt?.payload.weapons).toContain('lrm-20');

      // Airborne target cannot be engaged by indirect fire -> 0.
      const airborneTarget = makeUnit({
        ...blockedTarget,
        unitId: 'opp-airborne',
        unitType: 'Aerospace Fighter',
        isAirborne: true,
      });
      expect(scoreTarget(attacker, airborneTarget, undefined, { grid })).toBe(
        0,
      );
      expect(expectedDamage(attacker, airborneTarget, { grid })).toBe(0);
    });

    it('applies intervening and target-hex woods modifiers when grid is supplied', () => {
      const grid = makeGrid(6, {
        '1,0': { terrain: 'light_woods' },
        '2,0': { terrain: 'heavy_woods' },
      });
      const attacker = makeUnit({
        unitId: 'p1',
        position: { q: 0, r: 0 },
        weapons: [makeWeapon({ id: 'ml', name: 'Medium Laser' })],
      });
      const woodsTarget = makeUnit({
        unitId: 't-woods',
        position: { q: 2, r: 0 },
        weapons: [makeWeapon({ id: 'ml', name: 'Medium Laser', damage: 5 })],
      });
      const clearTarget = makeUnit({
        unitId: 't-clear',
        position: { q: 0, r: 2 },
        weapons: [makeWeapon({ id: 'ml', name: 'Medium Laser', damage: 5 })],
      });

      // Clear target: TN 4 -> 1.25 * 8/12.
      // Woods target: Gunnery 4 + intervening light woods (+1) + target heavy woods (+2) = TN 7 -> 1.25 * 5/12.
      expect(
        scoreTarget(attacker, clearTarget, undefined, { grid }),
      ).toBeCloseTo(1.25 * (8 / 12), 6);
      expect(
        scoreTarget(attacker, woodsTarget, undefined, { grid }),
      ).toBeCloseTo(1.25 * (5 / 12), 6);
    });
  });

  describe('actual weapon range brackets, movement, TMM, heat, SPAs, and immobile state', () => {
    it('uses real weapon range brackets (LRM-20 Short at dist 7) and target TMM', () => {
      const lrm20 = makeWeapon({
        id: 'lrm-20',
        name: 'LRM-20',
        shortRange: 7,
        mediumRange: 14,
        longRange: 21,
        minRange: 6,
        damage: 20,
        heat: 6,
        ammoPerTon: 6,
      });
      const attacker = makeUnit({
        unitId: 'a',
        position: { q: 0, r: 0 },
        weapons: [lrm20],
        ammo: { 'lrm-20': 6 },
      });
      const stationaryTarget = makeUnit({
        unitId: 't-still',
        position: { q: 7, r: 0 },
        movementType: MovementType.Stationary,
        hexesMoved: 0,
        weapons: [makeWeapon({ id: 'w', damage: 5 })],
      });
      const jumpingTarget = makeUnit({
        unitId: 't-jump',
        position: { q: 7, r: 0 },
        movementType: MovementType.Jump,
        hexesMoved: 5,
        weapons: [makeWeapon({ id: 'w', damage: 5 })],
      });

      // Stationary at dist 7 with LRM-20 Short (+0): TN 4 -> 1.25 * 8/12.
      expect(scoreTarget(attacker, stationaryTarget)).toBeCloseTo(
        1.25 * (8 / 12),
        6,
      );
      // Jumping 5 hexes (+3 TMM): TN 7 -> 1.25 * 5/12.
      expect(scoreTarget(attacker, jumpingTarget)).toBeCloseTo(
        1.25 * (5 / 12),
        6,
      );
      expect(scoreTarget(attacker, stationaryTarget)).toBeGreaterThan(
        scoreTarget(attacker, jumpingTarget),
      );
    });

    it('applies attacker heat, attacker movement, SPAs, and target immobile (-4) via projectAIUnit', () => {
      const ml = makeWeapon({ id: 'ml', name: 'Medium Laser', damage: 5 });
      const hotRunner = projectAIUnit(
        {
          ...createMinimalUnitState('a-hot', GameSide.Player, { q: 0, r: 0 }),
          heat: 14,
          movementThisTurn: MovementType.Run,
        },
        [ml],
        4,
        {},
      );
      const hotRunnerWithSpa = projectAIUnit(
        {
          ...createMinimalUnitState('a-hot-spa', GameSide.Player, {
            q: 0,
            r: 0,
          }),
          heat: 14,
          movementThisTurn: MovementType.Run,
          abilities: ['some_like_it_hot'],
        },
        [ml],
        4,
        {},
      );
      const mobileTarget = projectAIUnit(
        createMinimalUnitState('t-mob', GameSide.Opponent, { q: 2, r: 0 }),
        [ml],
        4,
        {},
      );
      const shutdownTarget = projectAIUnit(
        {
          ...createMinimalUnitState('t-shut', GameSide.Opponent, {
            q: 2,
            r: 0,
          }),
          shutdown: true,
        },
        [ml],
        4,
        {},
      );

      // Mobile target: Gunnery 4 + Run 2 + Heat 2 = TN 8 -> 1.25 * 4/12.
      expect(scoreTarget(hotRunner, mobileTarget)).toBeCloseTo(
        1.25 * (4 / 12),
        6,
      );
      // Some Like It Hot reduces +2 heat penalty by 1 -> TN 7 -> 1.25 * 5/12.
      expect(scoreTarget(hotRunnerWithSpa, mobileTarget)).toBeCloseTo(
        1.25 * (5 / 12),
        6,
      );
      // Shutdown target: TN 8 - 4 = TN 4 -> 1.25 * 8/12.
      expect(scoreTarget(hotRunner, shutdownTarget)).toBeCloseTo(
        1.25 * (8 / 12),
        6,
      );
    });
  });

  describe('AIFireCoordinator, AILancePlanner, and coordinated BotPlayer parity', () => {
    it('prevents premature finishable-target release when cover, hull-down, and wounds reduce expectedDamage', () => {
      const grid = makeGrid(6, { '1,0': { elevation: 1 } });
      const tenDmg = makeWeapon({
        id: 'll-1',
        name: 'Large Laser',
        damage: 10,
        heat: 8,
      });
      const f1 = projectAIUnit(
        {
          ...createMinimalUnitState('f1', GameSide.Player, { q: 0, r: 0 }),
          unitType: 'BattleMech',
          pilotWounds: 2,
        },
        [tenDmg],
        4,
        {},
      );
      const f2 = projectAIUnit(
        {
          ...createMinimalUnitState('f2', GameSide.Player, { q: 0, r: 1 }),
          unitType: 'BattleMech',
          pilotWounds: 2,
        },
        [tenDmg],
        4,
        {},
      );
      const t1Base = projectAIUnit(
        {
          ...createMinimalUnitState('t1', GameSide.Opponent, { q: 2, r: 0 }),
          unitType: 'BattleMech',
          hullDown: true,
        },
        [makeWeapon({ id: 'e-ll', name: 'Large Laser', damage: 10 })],
        4,
        {},
      );
      const t1: IAIUnitState = { ...t1Base, structureState: makeDurability(5) };
      const t2Base = projectAIUnit(
        createMinimalUnitState('t2', GameSide.Opponent, { q: 0, r: 3 }),
        [makeWeapon({ id: 'e-ml', name: 'Medium Laser', damage: 5 })],
        4,
        {},
      );
      const t2: IAIUnitState = {
        ...t2Base,
        structureState: makeDurability(40),
      };

      // Without grid (cover/hull-down unseen): TN 6 (Gunnery 4 + Wounds 2) -> expectedDamage = 5 >= 5,
      // so f1 alone finishes t1 and releases f2 -> t2.
      const boardlessPlan = planTurn([f1, f2], [t1, t2]);
      expect(expectedDamage(f1, t1)).toBeCloseTo(5, 6);
      expect(boardlessPlan.fireAssignment.assignments.get('f1')).toBe('t1');
      expect(boardlessPlan.fireAssignment.assignments.get('f2')).toBe('t2');

      // With grid (cover + hull-down +2): TN 8 -> expectedDamage = 10 * 4/12 = 3.333 < 5,
      // so f1 alone CANNOT finish t1 and f2 must stay concentrated on t1.
      const plan = planTurn([f1, f2], [t1, t2], undefined, { grid });
      expect(expectedDamage(f1, t1, { grid })).toBeCloseTo(10 / 3, 6);
      expect(plan.fireAssignment.assignments.get('f1')).toBe('t1');
      expect(plan.fireAssignment.assignments.get('f2')).toBe('t1');
      expect(plan.fireAssignment.finishableTargets).toContain('t1');
    });

    it('falls back from a LOS-blocked coordinated assignment when grid is provided to BotPlayer.playAttackPhase', () => {
      const grid = makeGrid(6, { '1,0': { elevation: 2 } });
      const attacker = makeUnit({
        unitId: 'f1',
        position: { q: 0, r: 0 },
        facing: Facing.Southeast,
        weapons: [makeWeapon({ id: 'ml', name: 'Medium Laser', damage: 5 })],
      });
      const blocked = makeUnit({
        unitId: 'opp-blocked',
        position: { q: 2, r: 0 },
        weapons: [makeWeapon({ id: 'ppc', name: 'PPC', damage: 20 })],
      });
      const open = makeUnit({
        unitId: 'opp-open',
        position: { q: 0, r: 2 },
        weapons: [makeWeapon({ id: 'ml', name: 'Medium Laser', damage: 5 })],
      });

      const boardlessPlan = planTurn([attacker], [blocked, open]);
      expect(boardlessPlan.fireAssignment.assignments.get('f1')).toBe(
        'opp-blocked',
      );

      const lanceContext: IAILanceContext = {
        plan: boardlessPlan,
        lancemates: [attacker],
      };
      const bot = new BotPlayer(new SeededRandom(11), ELITE_BEHAVIOR);
      const evt = bot.playAttackPhase(
        attacker,
        [blocked, open],
        lanceContext,
        grid,
      );
      expect(evt?.payload.targetId).toBe('opp-open');

      const threatMap = buildThreatMap([attacker], [blocked, open], { grid });
      const fire = coordinateFire([attacker], [blocked, open], threatMap, {
        grid,
      });
      expect(fire.assignments.get('f1')).toBe('opp-open');
    });

    it('preserves boardless physical-attack target selection semantics even for disarmed attackers', () => {
      const disarmed = makeUnit({
        unitId: 'melee-a',
        position: { q: 0, r: 0 },
        weapons: [],
      });
      const heavyThreat = makeUnit({
        unitId: 'heavy',
        position: { q: 1, r: 0 },
        weapons: [makeWeapon({ id: 'ac20', name: 'AC/20', damage: 20 })],
      });
      const lightThreat = makeUnit({
        unitId: 'light',
        position: { q: 0, r: 1 },
        weapons: [makeWeapon({ id: 'sl', name: 'Small Laser', damage: 3 })],
      });

      const bot = new BotPlayer(new SeededRandom(5));
      const evt = bot.playPhysicalAttackPhase(disarmed, [
        lightThreat,
        heavyThreat,
      ]);
      expect(evt?.type).toBe(GameEventType.PhysicalAttackDeclared);
      expect(evt?.payload.targetId).toBe('heavy');
    });
  });
});

describe('an armor-piercing round (TWRulesAmmo.java:77-88)', () => {
  it('is weighed one harder to hit with, as it is resolved', () => {
    const gun = makeWeapon({ id: 'gun', name: 'AC/20' });
    const toHit = (munition?: 'armor-piercing') =>
      estimateAIAttackToHit(
        makeUnit({
          unitId: 'shooter',
          weapons: [gun],
          ammoState: {
            bin: {
              binId: 'bin',
              weaponType: 'ac-20',
              location: 'right_torso',
              remainingRounds: 5,
              maxRounds: 5,
              isExplosive: true,
              ...(munition && { munition }),
            },
          },
        }),
        makeUnit({ unitId: 'target', position: { q: 0, r: 2 } }),
        { weapon: gun },
      ).finalToHit;

    expect(toHit('armor-piercing')).toBe(toHit() + 1);
  });
});
