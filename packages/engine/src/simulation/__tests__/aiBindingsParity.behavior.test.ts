/**
 * Dedicated behavior tests for Simulation AI Binding Parity (Splices 1-4).
 *
 * Covers:
 * - Splice 1: `toAIUnitState` threads `secondaryFacing` (including 2-hexside
 *   extended twist) and `combatStateKind` while locking twist for prone/non-Mech
 *   units; `BotPlayer.playAttackPhase` clears both `torsoTwist` and
 *   `secondaryFacing` for retreating attackers.
 * - Splice 2: `IAIPlayer.playAttackPhase` / `BotPlayer.playAttackPhase` /
 *   `selectCoordinatedTarget` / `runWeaponAttackForUnit` thread optional `grid`
 *   so represented underwater & torpedo checks run during AI planning (preserving
 *   the 2-arg call shape when `grid` is absent).
 * - Splice 3: `toAIUnitState` stamps missing `weapon.location` from
 *   `unit.weaponLocationById` without overwriting explicit `weapon.location`.
 * - Splice 4: Single-owner alias convergence in `hullDownRestrictions.ts` and
 *   `weaponMountFiringArc.ts` (Tripod `CL`/`cleg`/`c_leg` leg aliases; vehicle
 *   `Combat Vehicle`/`Tank`/`Support Tank`/`Support VTOL`/`Large Support Tank`
 *   aliases shared by both runner legality and `AttackAI`).
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`
 * = `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `Mek.java:2499-2504,2510-2517,2533-2535,2657-2667,2695-2700`
 * - `TripodMek.java:66,101-103`
 * - `Tank.java:1306-1308`, `SupportTank.java:54`, `VTOL.java:75`,
 *   `SupportVTOL.java:52`, `LargeSupportTank.java:59`
 * - `ComputeToHitIsImpossible.java:598-610,694-708`
 */

import { describe, expect, it } from '@jest/globals';

import { VehicleLocation } from '@/types/construction/UnitLocation';
import {
  Facing,
  FiringArc,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  MovementType,
  type IGameEvent,
  type IGameState,
  type IHex,
  type IHexGrid,
  type IUnitGameState,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import {
  HULL_DOWN_LEG_WEAPON_BLOCKED_REASON,
  hullDownLegWeaponBlockedReason,
  isLegMountedWeaponLocation,
  isRepresentedVehicleAttacker,
  normalizeWeaponMountLocation,
} from '@/utils/gameplay/hullDownRestrictions';
import { createVehicleCombatState } from '@/utils/gameplay/vehicleDamage';
import { isUntwistedLegWeaponLocation } from '@/utils/gameplay/weaponMountFiringArc';

import type { IAILanceContext, IAIPlayer, IAttackEvent } from '../ai/IAIPlayer';
import type { IAIUnitState, IBotBehavior, IWeapon } from '../ai/types';

import { planTurn } from '../ai/AILancePlanner';
import { AttackAI } from '../ai/AttackAI';
import { BotPlayer } from '../ai/BotPlayer';
import { SeededRandom } from '../core/SeededRandom';
import { InvariantRunner } from '../invariants/InvariantRunner';
import { runWeaponAttackForUnit } from '../runner/__tests__/unitWeaponFire';
import { runAttackPhase } from '../runner/phases/weaponAttack';
import { isRunnerVehicleAttacker } from '../runner/phases/weaponAttackMountLegality';
import {
  createMinimalUnitState,
  toAIUnitState,
} from '../runner/SimulationRunnerSupport';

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

function makeWaterGrid(
  radius: number,
  waterDepthByKey: Readonly<Record<string, number>> = {},
): IHexGrid {
  const hexes = new Map<string, IHex>();
  for (let q = -radius; q <= radius; q++) {
    for (let r = -radius; r <= radius; r++) {
      if (Math.abs(q + r) > radius) continue;
      const key = `${q},${r}`;
      const depth = waterDepthByKey[key] ?? 0;
      hexes.set(key, {
        coord: { q, r },
        occupantId: null,
        terrain: depth > 0 ? `water:${depth}` : 'clear',
        elevation: 0,
      });
    }
  }
  return { config: { radius }, hexes };
}

function makeGameState(units: readonly IUnitGameState[]): IGameState {
  const unitMap: Record<string, IUnitGameState> = {};
  for (const unit of units) {
    unitMap[unit.id] = unit;
  }
  return {
    turn: 1,
    phase: GamePhase.WeaponAttack,
    status: GameStatus.Active,
    gameId: 'no-grid-call-shape',
    activationIndex: 0,
    turnEvents: [],
    units: unitMap,
    initiativeWinner: GameSide.Player,
  };
}

const ELITE_BEHAVIOR: IBotBehavior = {
  retreatThreshold: 0.3,
  retreatEdge: 'nearest',
  safeHeatThreshold: 13,
  tier: 'Elite',
};

describe('Simulation AI binding parity (Splices 1-4)', () => {
  describe('Splice 1: secondaryFacing, combatStateKind, and retreat twist suppression', () => {
    it('threads 2-hexside extended secondaryFacing through toAIUnitState into BotPlayer while keeping leg mounts on primary facing', () => {
      const ctFront = makeWeapon({
        id: 'ct-front',
        location: 'CT',
        mountingArc: FiringArc.Front,
      });
      const llFront = makeWeapon({
        id: 'll-front',
        location: 'LL',
        mountingArc: FiringArc.Front,
      });

      const attackerUnit: IUnitGameState = {
        ...createMinimalUnitState('player-1', GameSide.Player, { q: 0, r: 0 }),
        facing: Facing.North,
        secondaryFacing: Facing.Southeast,
        torsoTwist: undefined,
      };
      const targetUnit: IUnitGameState = {
        ...createMinimalUnitState('opponent-1', GameSide.Opponent, {
          q: 1,
          r: 1,
        }),
      };

      const aiAttacker = toAIUnitState(attackerUnit, [ctFront, llFront]);
      const aiTarget = toAIUnitState(targetUnit);

      expect(aiAttacker.secondaryFacing).toBe(Facing.Southeast);
      expect(aiAttacker.torsoTwist).toBeUndefined();

      const bot = new BotPlayer(new SeededRandom(42));
      const event = bot.playAttackPhase(aiAttacker, [aiTarget]);
      expect(event).not.toBeNull();
      expect(event?.payload.weapons).toEqual(['ct-front']);
    });

    it('threads combatStateKind for vehicles, omits a torso twist for vehicles/prone Mechs, and blocks hull-down vehicle front fire even without unitType', () => {
      const vehicleState = createVehicleCombatState({
        unitId: 'player-veh',
        motionType: GroundMotionType.TRACKED,
        originalCruiseMP: 4,
        armor: {},
        structure: {},
        turretType: TurretType.SINGLE,
      });
      const frontWeapon = makeWeapon({
        id: 'veh-front',
        location: 'front',
        mountingArc: FiringArc.Front,
      });
      const turretWeapon = makeWeapon({
        id: 'veh-turret',
        vehicleMountLocation: VehicleLocation.TURRET,
        vehicleIsTurretMounted: true,
        mountingArcs: [
          FiringArc.Front,
          FiringArc.Left,
          FiringArc.Right,
          FiringArc.Rear,
        ],
      });

      const untypedVehicle: IUnitGameState = {
        ...createMinimalUnitState('player-veh', GameSide.Player, {
          q: 0,
          r: 0,
        }),
        unitType: undefined,
        facing: Facing.North,
        secondaryFacing: Facing.Northeast,
        torsoTwist: 'left',
        hullDown: true,
        combatState: { kind: 'vehicle', state: vehicleState },
      };
      const aiVehicle = toAIUnitState(untypedVehicle, [
        frontWeapon,
        turretWeapon,
      ]);

      expect(aiVehicle.combatStateKind).toBe('vehicle');
      expect(aiVehicle.secondaryFacing).toBe(Facing.Northeast);
      expect(aiVehicle.torsoTwist).toBeUndefined();

      const frontTarget = toAIUnitState(
        createMinimalUnitState('opponent-front', GameSide.Opponent, {
          q: 0,
          r: -2,
        }),
      );
      const bot = new BotPlayer(new SeededRandom(7));
      const event = bot.playAttackPhase(aiVehicle, [frontTarget]);
      expect(event?.payload.weapons).toEqual(['veh-turret']);

      // Prone BattleMech omits both secondaryFacing and torsoTwist.
      const proneMech: IUnitGameState = {
        ...createMinimalUnitState('player-prone', GameSide.Player, {
          q: 0,
          r: 0,
        }),
        facing: Facing.North,
        secondaryFacing: Facing.Northeast,
        torsoTwist: 'left',
        prone: true,
      };
      const aiProne = toAIUnitState(proneMech, [frontWeapon]);
      expect(aiProne.secondaryFacing).toBeUndefined();
      expect(aiProne.torsoTwist).toBeUndefined();
    });

    it('clears secondaryFacing alongside torsoTwist when a retreating Mech plans attacks in BotPlayer', () => {
      const ctFront = makeWeapon({
        id: 'ct-front',
        location: 'CT',
        mountingArc: FiringArc.Front,
      });
      const ctRear = makeWeapon({
        id: 'ct-rear',
        location: 'CT',
        mountingArc: FiringArc.Rear,
      });

      const retreatingMech: IAIUnitState = {
        ...toAIUnitState(
          {
            ...createMinimalUnitState('player-retreat', GameSide.Player, {
              q: 0,
              r: 0,
            }),
            facing: Facing.North,
            secondaryFacing: Facing.Northeast,
          },
          [ctFront, ctRear],
        ),
        isRetreating: true,
      };
      expect(retreatingMech.secondaryFacing).toBe(Facing.Northeast);

      // (2,-1) is Front of Northeast (twisted) but Right of North (primary).
      const twistedTarget = toAIUnitState(
        createMinimalUnitState('opponent-east', GameSide.Opponent, {
          q: 2,
          r: -1,
        }),
      );
      const bot = new BotPlayer(new SeededRandom(11));
      expect(bot.playAttackPhase(retreatingMech, [twistedTarget])).toBeNull();

      // Rear target at (0,2) is still covered by ct-rear under primary North facing.
      const rearTarget = toAIUnitState(
        createMinimalUnitState('opponent-south', GameSide.Opponent, {
          q: 0,
          r: 2,
        }),
      );
      const rearEvent = bot.playAttackPhase(retreatingMech, [rearTarget]);
      expect(rearEvent?.payload.weapons).toEqual(['ct-rear']);
    });
  });

  describe('Splice 2: grid threading into playAttackPhase, BotPlayerAttackDecision, and weaponAttackUnit', () => {
    it('threads grid from runAttackPhase / runWeaponAttackForUnit into BotPlayer so submerged and dry water rules avoid invalid declarations', () => {
      const laser = makeWeapon({
        id: 'ml',
        name: 'Medium Laser',
        damage: 5,
        heat: 3,
      });
      const torpedo = makeWeapon({
        id: 'srt-6',
        damage: 12,
        heat: 4,
        isTorpedo: true,
      });
      const attacker: IUnitGameState = {
        ...createMinimalUnitState('player-1', GameSide.Player, { q: 0, r: 0 }),
        facing: Facing.South,
        secondaryFacing: Facing.South,
        // A torpedo launcher is a missile launcher and needs rounds to fire.
        ammoState: {
          'srt-6-bin': {
            binId: 'srt-6-bin',
            weaponType: 'srt-6',
            location: 'left_torso',
            remainingRounds: 15,
            maxRounds: 15,
            isExplosive: true,
          },
        },
      };
      const target: IUnitGameState = {
        ...createMinimalUnitState('opponent-1', GameSide.Opponent, {
          q: 0,
          r: 2,
        }),
        facing: Facing.North,
        secondaryFacing: Facing.North,
      };
      const weaponsByUnit = new Map<string, readonly IWeapon[]>([
        ['player-1', [laser, torpedo]],
        ['opponent-1', [makeWeapon({ id: 'opp-ml' })]],
      ]);

      // Continuous water with submerged depth-2 target: BotPlayer declares ONLY torpedo, zero AttackInvalid.
      const submergedEvents: IGameEvent[] = [];
      runAttackPhase({
        state: makeGameState([attacker, target]),
        botPlayer: new BotPlayer(new SeededRandom(101)),
        grid: makeWaterGrid(4, { '0,0': 1, '0,1': 1, '0,2': 2 }),
        invariantRunner: new InvariantRunner(),
        violations: [],
        events: submergedEvents,
        gameId: 'water-submerged',
        random: new SeededRandom(101),
        weaponsByUnit,
      });
      const submergedDeclared = submergedEvents.filter(
        (e) =>
          e.type === GameEventType.AttackDeclared &&
          (e.payload as { attackerId?: string }).attackerId === 'player-1',
      );
      const submergedInvalid = submergedEvents.filter(
        (e) => e.type === GameEventType.AttackInvalid,
      );
      expect(
        submergedDeclared.map(
          (e) => (e.payload as { weapons: readonly string[] }).weapons,
        ),
      ).toEqual([['srt-6']]);
      expect(submergedInvalid).toEqual([]);

      // Dry board: BotPlayer declares ONLY laser, zero AttackInvalid.
      const dryEvents: IGameEvent[] = [];
      runAttackPhase({
        state: makeGameState([attacker, target]),
        botPlayer: new BotPlayer(new SeededRandom(101)),
        grid: makeWaterGrid(4),
        invariantRunner: new InvariantRunner(),
        violations: [],
        events: dryEvents,
        gameId: 'water-dry',
        random: new SeededRandom(101),
        weaponsByUnit,
      });
      const dryDeclared = dryEvents.filter(
        (e) =>
          e.type === GameEventType.AttackDeclared &&
          (e.payload as { attackerId?: string }).attackerId === 'player-1',
      );
      const dryInvalid = dryEvents.filter(
        (e) => e.type === GameEventType.AttackInvalid,
      );
      expect(
        dryDeclared.map(
          (e) => (e.payload as { weapons: readonly string[] }).weapons,
        ),
      ).toEqual([['ml']]);
      expect(dryInvalid).toEqual([]);
    });

    it('preserves exact 2-argument playAttackPhase call shape when runWeaponAttackForUnit omits grid', () => {
      const attacker = createMinimalUnitState('player-1', GameSide.Player, {
        q: 0,
        r: 0,
      });
      const target = createMinimalUnitState('opponent-1', GameSide.Opponent, {
        q: 0,
        r: 2,
      });
      const receivedArgCounts: number[] = [];
      const spyPlayer: IAIPlayer = {
        evaluateRetreat: () => null,
        playMovementPhase: () => null,
        playAttackPhase(...args): IAttackEvent | null {
          receivedArgCounts.push(args.length);
          return null;
        },
        playPhysicalAttackPhase: () => null,
      };

      const state = makeGameState([attacker, target]);
      const allAIUnits = [toAIUnitState(attacker), toAIUnitState(target)];

      runWeaponAttackForUnit({
        currentState: state,
        unitId: 'player-1',
        botPlayer: spyPlayer,
        allAIUnits,
        events: [],
        gameId: 'no-grid-call-shape',
        d6Roller: () => 4,
        getOrSeedManifest: () => ({}),
      });
      expect(receivedArgCounts).toEqual([2]);
    });

    it('threads grid into selectCoordinatedTarget so Elite focus-fire falls back when assigned target is submerged and unreachable', () => {
      const laser = makeWeapon({ id: 'ml', damage: 5, heat: 3 });
      const friendly = toAIUnitState(
        {
          ...createMinimalUnitState('f1', GameSide.Player, { q: 0, r: 0 }),
          facing: Facing.South,
          secondaryFacing: Facing.South,
        },
        [laser],
      );
      const submergedAssigned = toAIUnitState(
        {
          ...createMinimalUnitState('submerged-enemy', GameSide.Opponent, {
            q: 0,
            r: 2,
          }),
        },
        [makeWeapon({ id: 'e-small', damage: 2, heat: 3 })],
      );
      const dryFallback = toAIUnitState(
        {
          ...createMinimalUnitState('dry-enemy', GameSide.Opponent, {
            q: 1,
            r: 2,
          }),
        },
        [makeWeapon({ id: 'e-big', damage: 30, heat: 3 })],
      );

      const enemies = [submergedAssigned, dryFallback];
      const basePlan = planTurn([friendly], enemies);
      const forcedPlan = {
        ...basePlan,
        fireAssignment: {
          ...basePlan.fireAssignment,
          assignments: new Map<string, string>([['f1', 'submerged-enemy']]),
        },
      };
      const lanceContext: IAILanceContext = {
        plan: forcedPlan,
        lancemates: [],
      };
      const waterGrid = makeWaterGrid(4, { '0,2': 2 });

      const eliteBot = new BotPlayer(new SeededRandom(55), ELITE_BEHAVIOR);
      const eventWithGrid = eliteBot.playAttackPhase(
        friendly,
        [friendly, ...enemies],
        lanceContext,
        waterGrid,
      );
      expect(eventWithGrid?.payload.targetId).toBe('dry-enemy');
      expect(eventWithGrid?.payload.weapons).toEqual(['ml']);
    });
  });

  describe('Splice 3: toAIUnitState stamps weaponLocationById onto weapons missing weapon.location', () => {
    it('stamps missing weapon locations from unit.weaponLocationById for hull-down and torso-twist parity without overwriting explicit locations', () => {
      const unlocatedLegLaser = makeWeapon({
        id: 'leg-ml',
        mountingArc: FiringArc.Front,
      });
      const explicitTorsoLaser = makeWeapon({
        id: 'ct-ml',
        location: 'CT',
        mountingArc: FiringArc.Front,
      });

      // Hull-down Mech with leg weapon location recorded only in weaponLocationById.
      const hullDownMech: IUnitGameState = {
        ...createMinimalUnitState('player-hd', GameSide.Player, { q: 0, r: 0 }),
        facing: Facing.South,
        secondaryFacing: Facing.South,
        hullDown: true,
        weaponLocationById: {
          'leg-ml': 'LL',
          'ct-ml': 'LL', // Must NOT overwrite explicit weapon.location ('CT').
        },
      };
      const aiHullDown = toAIUnitState(hullDownMech, [
        unlocatedLegLaser,
        explicitTorsoLaser,
      ]);

      expect(aiHullDown.weapons.find((w) => w.id === 'leg-ml')?.location).toBe(
        'LL',
      );
      expect(aiHullDown.weapons.find((w) => w.id === 'ct-ml')?.location).toBe(
        'CT',
      );

      const southTarget = toAIUnitState(
        createMinimalUnitState('opponent-s', GameSide.Opponent, { q: 0, r: 2 }),
      );
      const bot = new BotPlayer(new SeededRandom(19));
      expect(
        bot.playAttackPhase(aiHullDown, [southTarget])?.payload.weapons,
      ).toEqual(['ct-ml']);

      // Twisted Mech: weaponLocationById keeps 'leg-ml' anchored to primary North facing.
      const twistedMech: IUnitGameState = {
        ...createMinimalUnitState('player-twist', GameSide.Player, {
          q: 0,
          r: 0,
        }),
        facing: Facing.North,
        secondaryFacing: Facing.Northeast,
        weaponLocationById: { 'leg-ml': 'LL' },
      };
      const aiTwisted = toAIUnitState(twistedMech, [
        unlocatedLegLaser,
        explicitTorsoLaser,
      ]);
      const eastTarget = toAIUnitState(
        createMinimalUnitState('opponent-e', GameSide.Opponent, {
          q: 2,
          r: -1,
        }),
      );
      expect(
        bot.playAttackPhase(aiTwisted, [eastTarget])?.payload.weapons,
      ).toEqual(['ct-ml']);
    });

    it('stamps vehicle weaponLocationById front location so hull-down vehicle excludes front mount', () => {
      const frontLaser = makeWeapon({
        id: 'front-ml',
        mountingArc: FiringArc.Front,
      });
      const turretLaser = makeWeapon({
        id: 'turret-ml',
        vehicleMountLocation: VehicleLocation.TURRET,
        vehicleIsTurretMounted: true,
        mountingArcs: [
          FiringArc.Front,
          FiringArc.Left,
          FiringArc.Right,
          FiringArc.Rear,
        ],
      });
      const hullDownVehicle: IUnitGameState = {
        ...createMinimalUnitState('player-tank', GameSide.Player, {
          q: 0,
          r: 0,
        }),
        unitType: 'Combat Vehicle',
        facing: Facing.South,
        secondaryFacing: Facing.South,
        hullDown: true,
        weaponLocationById: { 'front-ml': 'front' },
      };
      const aiVehicle = toAIUnitState(hullDownVehicle, [
        frontLaser,
        turretLaser,
      ]);
      expect(aiVehicle.weapons.find((w) => w.id === 'front-ml')?.location).toBe(
        'front',
      );

      const target = toAIUnitState(
        createMinimalUnitState('opponent-s', GameSide.Opponent, { q: 0, r: 2 }),
      );
      const bot = new BotPlayer(new SeededRandom(23));
      expect(bot.playAttackPhase(aiVehicle, [target])?.payload.weapons).toEqual(
        ['turret-ml'],
      );
    });
  });

  describe('Splice 4: single-owner alias convergence in hullDownRestrictions and weaponMountFiringArc', () => {
    it('normalizes Tripod CL / cleg / c_leg short labels to center_leg across hull-down and mount-arc predicates', () => {
      for (const alias of ['CL', 'cl', 'cleg', 'c_leg', 'Center Leg']) {
        expect(normalizeWeaponMountLocation(alias)).toBe('center_leg');
        expect(isLegMountedWeaponLocation(alias)).toBe(true);
        expect(isUntwistedLegWeaponLocation(alias)).toBe(true);
        expect(hullDownLegWeaponBlockedReason(true, { location: alias })).toBe(
          HULL_DOWN_LEG_WEAPON_BLOCKED_REASON,
        );
      }

      const ai = new AttackAI();
      const tripodAttacker = toAIUnitState(
        {
          ...createMinimalUnitState('tripod-1', GameSide.Player, {
            q: 0,
            r: 0,
          }),
          facing: Facing.South,
          secondaryFacing: Facing.South,
          hullDown: true,
          isTripod: true,
        },
        [
          makeWeapon({ id: 'ct-ml', location: 'CT' }),
          makeWeapon({ id: 'cl-ml', location: 'CL' }),
          makeWeapon({ id: 'cleg-ml', location: 'cleg' }),
          makeWeapon({ id: 'c_leg-ml', location: 'c_leg' }),
        ],
      );
      const target = toAIUnitState(
        createMinimalUnitState('target-1', GameSide.Opponent, { q: 0, r: 2 }),
      );
      expect(ai.selectWeapons(tripodAttacker, target).map((w) => w.id)).toEqual(
        ['ct-ml'],
      );
    });

    it('recognizes non-canonical vehicle unitType aliases through isRepresentedVehicleAttacker for both runner and AttackAI', () => {
      for (const vehicleType of [
        UnitType.VEHICLE,
        UnitType.VTOL,
        UnitType.SUPPORT_VEHICLE,
        'Combat Vehicle',
        'Tank',
        'Support Tank',
        'Support VTOL',
        'Large Support Tank',
        'Large Support Vehicle',
      ]) {
        expect(isRepresentedVehicleAttacker({ unitType: vehicleType })).toBe(
          true,
        );
        expect(
          isRunnerVehicleAttacker({
            ...createMinimalUnitState('v-1', GameSide.Player, { q: 0, r: 0 }),
            unitType: vehicleType,
          }),
        ).toBe(true);
      }

      for (const nonVehicleType of [
        UnitType.BATTLEMECH,
        UnitType.INFANTRY,
        UnitType.BATTLE_ARMOR,
        UnitType.PROTOMECH,
        UnitType.AEROSPACE,
        undefined,
      ]) {
        expect(isRepresentedVehicleAttacker({ unitType: nonVehicleType })).toBe(
          false,
        );
      }

      // AttackAI blocks hull-down front weapon (via location='front', no vehicleMountLocation, no combatStateKind)
      // for non-canonical vehicle unitType aliases.
      const ai = new AttackAI();
      const target = toAIUnitState(
        createMinimalUnitState('t-1', GameSide.Opponent, { q: 0, r: 2 }),
      );
      for (const alias of [
        'Combat Vehicle',
        'Tank',
        'Support Tank',
        'Support VTOL',
      ]) {
        const hullDownAliasVehicle = toAIUnitState(
          {
            ...createMinimalUnitState(`veh-${alias}`, GameSide.Player, {
              q: 0,
              r: 0,
            }),
            unitType: alias,
            facing: Facing.South,
            secondaryFacing: Facing.South,
            hullDown: true,
          },
          [
            makeWeapon({
              id: 'front-mg',
              location: 'front',
              mountingArc: FiringArc.Front,
            }),
            makeWeapon({
              id: 'turret-ac',
              location: 'turret',
              mountingArcs: [
                FiringArc.Front,
                FiringArc.Left,
                FiringArc.Right,
                FiringArc.Rear,
              ],
            }),
          ],
        );
        expect(
          ai.selectWeapons(hullDownAliasVehicle, target).map((w) => w.id),
        ).toEqual(['turret-ac']);
      }
    });
  });
});
