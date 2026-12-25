/**
 * Exercise declarations with the same unit state in each live consumer.
 * MegaMek 48fcb2f64, ComputeEnvironmentalToHitMods.java:61-148.
 * Local rules in firing-arc-calculation and aerospace-deployment own the
 * pivot modifier and indirect-fire restriction respectively.
 */
import type {
  IEnvironmentalConditions,
  IGameEvent,
  IGameUnit,
} from '@/types/gameplay';

import { legalDeclaredTargetIdsForPrimarySelection } from '@/simulation/runner/phases/weaponAttackMountLegality';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import {
  Facing,
  GameEventType,
  GameSide,
  MovementType,
  RangeBracket,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import { INDIRECT_FIRE_AIRBORNE_TARGET_REJECTION } from '@/utils/gameplay/aerospace/groundToAir';
import { roll2d6 } from '@/utils/gameplay/diceTypes';
import { createEnvironmentalConditions } from '@/utils/gameplay/environmentalModifiers';
import {
  createPilotHitEvent,
  createCriticalHitResolvedEvent,
} from '@/utils/gameplay/gameEvents';
import {
  appendEvent,
  declareMovement,
  hydrateGameSessionFromEvents,
  isOwnedGameSession,
  lockMovement,
  resolveAttack,
} from '@/utils/gameplay/gameSession';
import { buildDeclaredAttackToHit } from '@/utils/gameplay/gameSessionCore.attackToHit';
import {
  makeInfantryUnit,
  SAMPLE_AERO_INIT,
  SAMPLE_GROUNDED_DROPSHIP,
  SAMPLE_BA_INIT,
  SAMPLE_VEHICLE_INIT,
} from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';
import { sessionFireChoice } from '@/utils/gameplay/sessionThroughFlight';
import { calculateToHit } from '@/utils/gameplay/toHit/calculate';
import {
  buildWeaponAttackAttackerToHitState,
  buildWeaponAttackTargetToHitState,
} from '@/utils/gameplay/toHit/stateHydration';
import { markTurretPivoted } from '@/utils/gameplay/vehicleTurretLifecycle';
import { buildWeaponAttacks } from '@/utils/gameplay/weaponAttackBuilder';

import { declareAuthoritativeAIAttack } from '../aiAttackDeclaration';
import { applyInteractiveSessionAttack } from '../InteractiveSession.actions.attack';
import { deriveCommittedAttackProjection } from '../InteractiveSession.actions.attackProjection';
import {
  buildWeaponAttackSession,
  makeGrid,
  makeLrm10,
  makeMediumLaser,
  newEvents,
} from './attackSessionFixtures';
import {
  declaration,
  declaredBy,
  forecast,
  plan,
  simulate,
} from './rangedAttackAgreementFixtures';

const grid = makeGrid(8);
const laser = makeMediumLaser('laser');
const lrm = makeLrm10('lrm-10-1');
const airborneFighter: Partial<IGameUnit> = {
  unitType: UnitType.AEROSPACE,
  aerospaceInit: {
    ...SAMPLE_AERO_INIT,
    altitude: 2,
    airborneState: 'airborne',
  },
};
const landedSmallCraft = {
  unitType: UnitType.SMALL_CRAFT,
  aerospaceInit: {
    ...SAMPLE_AERO_INIT,
    armorByArc: { nose: 20, leftSide: 15, rightSide: 15, aft: 10 },
    altitude: 0,
    airborneState: 'grounded',
  },
} as const;
const infantry = {
  unitType: UnitType.INFANTRY,
  infantryInit: makeInfantryUnit(),
};
const battleArmor = {
  unitType: UnitType.BATTLE_ARMOR,
  battleArmorInit: SAMPLE_BA_INIT,
};

function vehicle(
  motionType: GroundMotionType,
  altitude = 0,
): Partial<IGameUnit> {
  return {
    unitType:
      motionType === GroundMotionType.VTOL ? UnitType.VTOL : UnitType.VEHICLE,
    vehicleInit: { ...SAMPLE_VEHICLE_INIT, motionType, altitude },
  };
}

interface IMove {
  readonly id: 'p1' | 'e1';
  readonly movement: MovementType;
  readonly distance: number;
}

function battle(
  attacker: Partial<IGameUnit> = {},
  target: Partial<IGameUnit> = {},
  environmentalConditions?: IEnvironmentalConditions,
  move?: IMove,
) {
  return buildWeaponAttackSession({
    units: [
      {
        id: 'p1',
        side: GameSide.Player,
        position: { q: 0, r: move?.id === 'p1' ? move.distance : 0 },
        facing: Facing.North,
        details: attacker,
      },
      {
        id: 'e1',
        side: GameSide.Opponent,
        position: { q: 0, r: -2 - (move?.id === 'e1' ? move.distance : 0) },
        facing: Facing.South,
        details: target,
      },
    ],
    environmentalConditions,
    turn2Movement: move
      ? (session) => {
          const unit = session.currentState.units[move.id];
          const to = { q: 0, r: move.id === 'p1' ? 0 : -2 };
          return lockMovement(
            declareMovement(
              session,
              move.id,
              unit.position,
              to,
              unit.facing,
              move.movement,
              move.distance,
              0,
              Array.from({ length: move.distance }, (_, index) => ({
                q: 0,
                r: unit.position.r + (move.id === 'p1' ? -1 : 1) * (index + 1),
              })),
              { hexesMoved: move.distance },
            ),
            move.id,
          );
        }
      : undefined,
  });
}

describe('native hit transport', () => {
  it.each([
    { family: 'tank', target: vehicle(GroundMotionType.TRACKED) },
    { family: 'VTOL', target: vehicle(GroundMotionType.VTOL, 2) },
    { family: 'fighter', target: airborneFighter },
    { family: 'landed Small Craft', target: landedSmallCraft },
  ])(
    'applies the same $family hit once in both engines and on replay',
    ({ target }) => {
      const initial = battle({}, target);
      const weaponRosters = new Map([['p1', [laser]]]);
      const declared = applyInteractiveSessionAttack({
        session: initial,
        attackerId: 'p1',
        targetId: 'e1',
        weaponIds: [laser.id],
        weaponsByUnit: weaponRosters,
        grid,
      });
      const shot = newEvents(initial, declared).find(
        (e) => e.type === GameEventType.AttackDeclared,
      );
      if (!shot) throw new Error('No declaration');
      const die = jest.fn(() => 4);
      const live = resolveAttack(
        declared,
        shot,
        () => roll2d6(die),
        die,
        weaponRosters,
        grid,
      );
      const runner = simulate(initial, laser, plan(laser), 4);
      expect(isOwnedGameSession(live)).toBe(true);
      const damage = (events: readonly IGameEvent[]) =>
        events
          .filter((e) => e.type === GameEventType.DamageApplied)
          .map(({ type, turn, phase, payload }) => ({
            type,
            turn,
            phase,
            payload,
          }));
      expect(damage(runner.events)).toHaveLength(1);
      expect(damage(runner.events)).toEqual(damage(newEvents(declared, live)));
      expect(runner.d6Roller.mock.calls.length).toBe(die.mock.calls.length);
      expect(runner.events.map((e) => e.sequence)).toEqual(
        runner.events.map((_, i) => initial.events.length + i),
      );
      const replay = hydrateGameSessionFromEvents(initial.id, [
        ...initial.events,
        ...runner.events,
      ]);
      const native = live.currentState.units.e1.combatState;
      expect(native).not.toEqual(initial.currentState.units.e1.combatState);
      expect(runner.state.units.e1.combatState).toEqual(native);
      expect(replay.currentState.units.e1.combatState).toEqual(native);
    },
  );
});

describe('grounded Small Craft identification', () => {
  it.each([
    { combatStateKind: undefined },
    { combatStateKind: 'vehicle' },
    { isAirborne: undefined },
    { unitType: UnitType.DROPSHIP },
  ] as const)(
    'does not infer a landing from partial or inconsistent facts %j',
    (override) => {
      const { p1, e1 } = battle({}, landedSmallCraft).currentState.units;
      const result = calculateToHit({
        attacker: buildWeaponAttackAttackerToHitState(p1, 4),
        target: {
          ...buildWeaponAttackTargetToHitState(e1, false),
          ...override,
        },
        rangeBracket: RangeBracket.Short,
        range: 2,
      });
      expect(result.finalToHit).toBe(4);
      expect(result.modifiers.map((m) => m.name)).not.toContain(
        'Grounded Small Craft',
      );
    },
  );
});

describe('represented chin turret', () => {
  it.each([true, false])(
    'accounts for a represented chin pivot only on a turret mount (%s)',
    (turret) => {
      const session = battle({
        unitType: UnitType.VEHICLE,
        vehicleInit: {
          motionType: GroundMotionType.TRACKED,
          turretType: TurretType.CHIN,
          originalCruiseMP: 4,
          armor: {},
          structure: {},
        },
      });
      const combat = session.currentState.units.p1.combatState;
      if (combat?.kind !== 'vehicle')
        throw new Error('Missing vehicle fixture');
      // No rotation command exists yet. Provide its represented result.
      const currentState = session.currentState;
      const units = currentState.units;
      const p1 = {
        ...units.p1,
        combatState: { ...combat, state: markTurretPivoted(combat.state) },
      };
      const pivoted = {
        ...session,
        currentState: { ...currentState, units: { ...units, p1 } },
      };
      const location = turret ? VehicleLocation.TURRET : VehicleLocation.FRONT;
      const weapon = makeMediumLaser('v1', {
        location,
        vehicleMountLocation: location,
        vehicleIsTurretMounted: turret,
      });
      const weapons = buildWeaponAttacks([weapon.id], [weapon], 'p1');
      const input = {
        session: pivoted,
        attackerId: 'p1',
        targetId: 'e1',
        weaponIds: [weapon.id],
        weaponsByUnit: new Map([['p1', [weapon]]]),
        grid,
      };
      const projected = deriveCommittedAttackProjection({
        input,
        weaponAttacks: weapons,
        targetHex: units.e1.position,
      });
      const raw = buildDeclaredAttackToHit(
        {
          ...input,
          weapons,
          range: 2,
          rangeBracket: RangeBracket.Short,
          indirectFireResolutionInput: undefined,
          targetPartialCover: false,
          interveningTerrainEffects: [],
          targetTerrainModifier: null,
        },
        { attacker: session.units[0], attackerUnit: p1, targetUnit: units.e1 },
      );
      const shot = declaration(simulate(pivoted, weapon).events);
      const tn = turret ? 5 : 4;
      expect([
        projected?.toHitNumber,
        raw.finalToHit,
        shot.toHitNumber,
      ]).toEqual([tn, tn, tn]);
      expect(forecast(pivoted, weapon)).toBe(tn);
      for (const mods of [
        projected?.toHitModifiers,
        raw.modifiers,
        shot.modifiers,
      ]) {
        expect(
          mods
            ?.filter((m) => m.name === 'Chin Turret Pivot')
            .map((m) => m.value),
        ).toEqual(turret ? [1] : []);
      }
    },
  );
});

describe.each(['interactive', 'gridless', 'complete', 'runner'] as const)(
  '%s family inputs',
  (path) => {
    // MegaMek 48fcb2f64, ComputeTargetToHitMods.java:313-319,
    // SmallCraft.java:157-160, Dropship.java:149-152, IAero.java:945-979.
    // In flight: +1 nose-on (ComputeTargetToHitMods.java:348-369) and a range
    // of 2 hexes + 2 x altitude (Compute.java:2018-2065); at altitude 2 that
    // is 6, medium: 4 + 2 + 1 = 7.
    it.each([
      { state: 'grounded', altitude: 0, expected: 3 },
      { state: 'landing', altitude: 0, expected: 5 },
      { state: 'taking-off', altitude: 0, expected: 5 },
      { state: 'airborne', altitude: 2, expected: 7 },
    ] as const)(
      'applies the Small Craft modifier only on the ground ($state at $altitude)',
      ({ state, altitude, expected }) => {
        const session = battle(
          {},
          {
            ...landedSmallCraft,
            aerospaceInit: {
              ...landedSmallCraft.aerospaceInit,
              altitude,
              airborneState: state,
            },
          },
        );
        const shot = declaredBy(path, session, laser);
        expect(shot.toHitNumber).toBe(expected);
        expect(forecast(session)).toBe(expected);
        expect(
          shot.modifiers.filter((m) => m.name === 'Grounded Small Craft'),
        ).toEqual(
          state === 'grounded' ? [expect.objectContaining({ value: -1 })] : [],
        );
      },
    );

    it.each([
      UnitType.AEROSPACE,
      UnitType.CONVENTIONAL_FIGHTER,
      UnitType.DROPSHIP,
    ])('keeps the Small Craft modifier off a %s', (unitType) => {
      const session = battle(
        {},
        {
          unitType,
          ...(unitType !== UnitType.DROPSHIP
            ? { aerospaceInit: { ...SAMPLE_AERO_INIT, altitude: 0 } }
            : SAMPLE_GROUNDED_DROPSHIP),
        },
      );
      const shot = declaredBy(path, session, laser);
      expect(shot.toHitNumber).toBe(4);
      expect(forecast(session)).toBe(4);
      expect(shot.modifiers.map((m) => m.name)).not.toContain(
        'Grounded Small Craft',
      );
    });

    // MegaMek 48fcb2f64 Compute.java:2791-2794 and ComputeTargetToHitMods.java:321-324.
    it.each([
      {
        who: 'infantry walking',
        unit: infantry,
        movement: MovementType.Walk,
        target: battleArmor,
        expected: 4,
      },
      {
        who: 'Battle Armor jumping',
        unit: battleArmor,
        movement: MovementType.Jump,
        target: {},
        expected: 4,
      },
      {
        who: 'Battle Armor with Jumping Jack',
        unit: { ...battleArmor, abilities: ['jumping_jack'] },
        movement: MovementType.Jump,
        target: battleArmor,
        expected: 4,
      },
      {
        who: 'Mech walking',
        unit: {},
        movement: MovementType.Walk,
        target: battleArmor,
        expected: 6,
      },
    ])(
      'prices $who independently of target size',
      ({ unit, movement, target, expected }) => {
        const session = battle(unit, target, undefined, {
          id: 'p1',
          movement,
          distance: 1,
        });
        expect(session.currentState.units.p1.movementThisTurn).toBe(movement);
        const result = declaredBy(path, session, laser);
        expect(result.toHitNumber).toBe(expected);
        expect(forecast(session)).toBe(expected);
      },
    );

    // Compute.java:3011-3013,3037-3060,3102-3145. Tier bonus is the local aerospace-deployment rule.
    it.each([
      {
        who: 'stationary squad',
        unit: battleArmor,
        movement: MovementType.Stationary,
        distance: 0,
        expected: 5,
      },
      {
        who: 'stationary VTOL aloft',
        unit: vehicle(GroundMotionType.VTOL, 2),
        movement: MovementType.Stationary,
        distance: 0,
        expected: 5,
      },
      {
        who: 'stationary WiGE aloft',
        unit: vehicle(GroundMotionType.WIGE, 2),
        movement: MovementType.Stationary,
        distance: 0,
        expected: 4,
      },
      {
        who: 'jump in place',
        unit: {},
        movement: MovementType.Jump,
        distance: 0,
        expected: 5,
      },
      {
        who: 'grounded VTOL',
        unit: vehicle(GroundMotionType.VTOL),
        movement: MovementType.Stationary,
        distance: 0,
        expected: 4,
      },
      {
        who: 'moving VTOL',
        unit: vehicle(GroundMotionType.VTOL, 2),
        movement: MovementType.Walk,
        distance: 3,
        expected: 6,
      },
      {
        who: 'moving WiGE aloft',
        unit: vehicle(GroundMotionType.WIGE, 2),
        movement: MovementType.Run,
        distance: 5,
        expected: 7,
      },
      {
        who: 'jumping VTOL aloft',
        unit: vehicle(GroundMotionType.VTOL, 2),
        movement: MovementType.Jump,
        distance: 3,
        expected: 6,
      },
      {
        who: 'moving fighter',
        unit: airborneFighter,
        movement: MovementType.Run,
        distance: 6,
        // No target movement: 4 + 2 (range 2 + 2x2 = 6) + 1 nose-on.
        expected: 7,
      },
      {
        who: 'landed fighter',
        unit: {
          unitType: UnitType.AEROSPACE,
          aerospaceInit: { ...SAMPLE_AERO_INIT, altitude: 0 },
        },
        movement: MovementType.Walk,
        distance: 3,
        expected: 4,
      },
    ])(
      'uses the family movement rule for a $who',
      ({ unit, movement, distance, expected }) => {
        const session = battle(
          {},
          unit,
          undefined,
          movement !== MovementType.Stationary
            ? { id: 'e1', movement, distance }
            : undefined,
        );
        expect(session.currentState.units.e1.hexesMovedThisTurn).toBe(distance);
        expect(session.currentState.units.e1.movementThisTurn).toBe(movement);
        expect(declaredBy(path, session, laser).toHitNumber).toBe(expected);
        expect(forecast(session)).toBe(expected);
      },
    );

    // ComputeAttackerToHitMods.java:425-441. Each vehicle role is a flag.
    it.each([
      {
        effect: 'commander_hit',
        motion: GroundMotionType.TRACKED,
        expected: 5,
      },
      { effect: 'copilot_hit', motion: GroundMotionType.VTOL, expected: 5 },
      { effect: 'driver_hit', motion: GroundMotionType.TRACKED, expected: 4 },
    ])(
      'reads a recorded $effect without pricing other crew roles',
      ({ effect, motion, expected }) => {
        const initial = battle(vehicle(motion));
        const session = appendEvent(
          initial,
          createCriticalHitResolvedEvent({
            gameId: initial.id,
            sequence: initial.events.length,
            turn: initial.currentState.turn,
            phase: initial.currentState.phase,
            unitId: 'p1',
            location: VehicleLocation.FRONT,
            slotIndex: 0,
            componentType: 'crew',
            componentName: effect,
            effect,
            destroyed: false,
          }),
        );
        expect(declaredBy(path, session, laser).toHitNumber).toBe(expected);
        expect(forecast(session)).toBe(expected);
      },
    );
    it('charges aerospace pilot hits separately from the local Mech default', () => {
      const initial = battle(airborneFighter);
      const wounded = appendEvent(
        initial,
        createPilotHitEvent({
          gameId: initial.id,
          sequence: initial.events.length,
          turn: initial.currentState.turn,
          phase: initial.currentState.phase,
          unitId: 'p1',
          wounds: 2,
          totalWounds: 2,
          source: 'head_hit',
          consciousnessCheckRequired: false,
        }),
      );
      expect(wounded.currentState.units.p1.pilotWounds).toBe(2);
      // A fighter fires only at what it flew over: here e1 at (0,-2), heading
      // north (ComputeToHitIsImpossible.java:940-1110).
      const fighter = wounded.currentState.units.p1;
      if (fighter.combatState?.kind !== 'aero')
        throw new Error('Not a fighter');
      const track = [0, -1, -2, -3].map((r) => ({ q: 0, r }));
      const flown: typeof wounded = {
        ...wounded,
        currentState: {
          ...wounded.currentState,
          units: {
            ...wounded.currentState.units,
            p1: {
              ...fighter,
              position: { q: 0, r: -3 },
              combatState: {
                kind: 'aero',
                state: {
                  ...fighter.combatState.state,
                  flight: {
                    path: track,
                    facings: track.map(() => Facing.North),
                    straightHexes: 3,
                    thrust: 0,
                    thrustInOneHex: 0,
                    descent: 0,
                  },
                },
              },
            },
          },
        },
      };
      stampFoldRevision(flown.currentState, flown.events);
      // The runner shows a striking fighter short of its target before it
      // declares; the other paths do that themselves.
      const session =
        path === 'runner' ? sessionFireChoice(flown, 'p1').session : flown;
      const result = declaredBy(path, session, laser);
      // 4 gunnery + 2 pilot hits + 2 strike
      // (ComputeAeroAttackerToHitMods.java:225-290); range 1 is short.
      expect(result.toHitNumber).toBe(8);
      expect(result.modifiers).toContainEqual(
        expect.objectContaining({ name: 'Aerospace Pilot Hits', value: 2 }),
      );
      expect(result.modifiers).toContainEqual(
        expect.objectContaining({ name: 'Attack from the air', value: 2 }),
      );
      expect(forecast(session)).toBe(8);
    });
    it.each(['env_specialist', undefined])(
      'uses pilot SPAs in heavy rain (%s)',
      (spa) => {
        const session = battle(
          { pilotSpas: spa ? [spa] : [], designatedEnvironment: 'rain' },
          {},
          createEnvironmentalConditions({ precipitation: 'heavy_rain' }),
        );
        const shot = declaredBy(path, session, laser);
        expect(shot.toHitNumber).toBe(spa ? 4 : 5);
        expect(forecast(session)).toBe(spa ? 4 : 5);
        expect(
          shot.modifiers
            .filter((m) => m.name.startsWith('Environmental Specialist'))
            .map((m) => m.value),
        ).toEqual(spa ? [-1] : []);
      },
    );
  },
);

const loadedLauncher: Partial<IGameUnit> = {
  ammoConstruction: [
    {
      binId: 'bin',
      weaponType: 'lrm-10',
      location: 'left_torso',
      maxRounds: 12,
      damagePerRound: 10,
      isExplosive: true,
    },
  ],
};

function loadedBattle() {
  return battle(loadedLauncher, airborneFighter);
}

describe('blocked line of sight and requested trajectory', () => {
  // MegaMek 48fcb2f64, ComputeToHit.java:412-477, ComputeToHitIsImpossible.java:532-535.
  const board = makeGrid(8, [{ coord: { q: 0, r: -1 }, elevation: 4 }]);
  it.each([
    { mode: 'Direct', spotter: true, permitted: false },
    { mode: 'Indirect', spotter: true, permitted: true },
    { mode: undefined, spotter: true, permitted: true },
    { mode: 'Indirect', spotter: false, permitted: false },
    { mode: undefined, spotter: false, permitted: false },
  ])(
    'checks $mode with spotter $spotter before choosing a primary and firing',
    ({ mode, spotter, permitted }) => {
      const session = buildWeaponAttackSession({
        units: [
          {
            id: 'p1',
            side: GameSide.Player,
            position: { q: 0, r: 0 },
            facing: Facing.North,
            details: loadedLauncher,
          },
          ...(spotter
            ? [
                {
                  id: 'spotter',
                  side: GameSide.Player,
                  position: { q: 2, r: -2 },
                  facing: Facing.Southwest,
                },
              ]
            : []),
          {
            id: 'e1',
            side: GameSide.Opponent,
            position: { q: 0, r: -2 },
            facing: Facing.South,
          },
        ],
      });
      const attackEvent = plan(
        lrm,
        mode ? { weaponModes: { [lrm.id]: mode } } : {},
      );
      const weaponsByUnit = new Map([['p1', [lrm]]]);
      const live = declareAuthoritativeAIAttack({
        session,
        attackEvent,
        attackerId: 'p1',
        grid: board,
        weaponsByUnit,
      });
      expect(live !== session).toBe(permitted);
      const primary = legalDeclaredTargetIdsForPrimarySelection({
        currentState: session.currentState,
        events: session.events,
        unitId: 'p1',
        attackEvent,
        hydratedWeapons: [lrm],
        weaponLookup: new Map([[lrm.id, lrm]]),
        grid: board,
      });
      const result = simulate(session, lrm, attackEvent, 1, board);
      if (permitted) {
        expect(declaration(result.events).toHitNumber).toBe(
          declaration(newEvents(session, live)).toHitNumber,
        );
        expect(result.d6Roller).toHaveBeenCalled();
        expect(result.state.units.p1.ammoState?.bin.remainingRounds).toBe(11);
      } else {
        expect(result.events).toMatchObject([
          {
            type: GameEventType.AttackInvalid,
            payload: { reason: 'NoLineOfSight', weaponId: lrm.id },
          },
        ]);
        expect(result.d6Roller).not.toHaveBeenCalled();
        expect(result.state.units.p1.ammoState?.bin.remainingRounds).toBe(12);
      }
      expect(primary).toEqual(permitted ? ['e1'] : []);
    },
  );
});

describe('indirect plans against airborne aerospace on a clear line', () => {
  it.each([
    { weaponModes: { [lrm.id]: 'Indirect' } },
    { indirectWeaponIds: [lrm.id] },
    { weaponModes: { [lrm.id]: 'ammo-mode' }, indirectWeaponIds: [lrm.id] },
  ])(
    'rejects %j before choosing a primary, expending rounds or rolling',
    (modes) => {
      const session = loadedBattle();
      const attackEvent = plan(lrm, modes);
      expect(session.currentState.units.p1.ammoState?.bin.remainingRounds).toBe(
        12,
      );
      expect(
        declareAuthoritativeAIAttack({
          session,
          attackEvent,
          attackerId: 'p1',
          grid,
          weaponsByUnit: new Map([['p1', [lrm]]]),
        }),
      ).toBe(session);
      const primaryIds = legalDeclaredTargetIdsForPrimarySelection({
        currentState: session.currentState,
        events: session.events,
        unitId: 'p1',
        attackEvent,
        hydratedWeapons: [lrm],
        weaponLookup: new Map([[lrm.id, lrm]]),
        grid,
      });
      const result = simulate(session, lrm, attackEvent);
      expect(result.events).toMatchObject([
        {
          type: GameEventType.AttackInvalid,
          payload: {
            reason: 'InvalidTarget',
            details: INDIRECT_FIRE_AIRBORNE_TARGET_REJECTION,
          },
        },
      ]);
      expect(primaryIds).toEqual([]);
      expect(result.d6Roller).not.toHaveBeenCalled();
      expect(result.state.units.p1.ammoState?.bin.remainingRounds).toBe(12);
    },
  );
  it('honors an explicit direct trajectory over a stale indirect list', () => {
    const result = simulate(
      loadedBattle(),
      lrm,
      plan(lrm, {
        weaponModes: { [lrm.id]: 'Direct' },
        indirectWeaponIds: [lrm.id],
      }),
    );
    expect(declaration(result.events).toHitNumber).toBe(5);
    expect(result.d6Roller).toHaveBeenCalled();
    expect(result.state.units.p1.ammoState?.bin.remainingRounds).toBe(11);
  });
});

it.each(['taking-off', 'landing', 'grounded'] as const)(
  'projects minimum range for altitude-zero %s with the same flight state as the roll',
  (airborneState) => {
    const session = battle(
      {},
      {
        unitType: UnitType.AEROSPACE,
        aerospaceInit: { ...SAMPLE_AERO_INIT, altitude: 0, airborneState },
      },
    );
    const weapon = makeMediumLaser('short-test', { minRange: 4 });
    const input = {
      session,
      attackerId: 'p1',
      targetId: 'e1',
      weaponIds: [weapon.id],
      weaponsByUnit: new Map([['p1', [weapon]]]),
      grid,
    };
    const projected = deriveCommittedAttackProjection({
      input,
      weaponAttacks: buildWeaponAttacks([weapon.id], [weapon]),
      targetHex: session.currentState.units.e1.position,
    });
    const penalty = airborneState === 'grounded' ? 3 : 0;
    // In flight the target is also shot at nose-on: +1 (MegaMek 48fcb2f64,
    // ComputeTargetToHitMods.java:348-369).
    const expected = airborneState === 'grounded' ? 7 : 5;
    expect(projected?.minimumRangePenalty ?? 0).toBe(penalty);
    expect(projected?.weaponRangeOptions[0]?.minimumRangePenalty ?? 0).toBe(
      penalty,
    );
    expect(projected?.toHitNumber).toBe(expected);
    expect(forecast(session, weapon)).toBe(expected);
  },
);
