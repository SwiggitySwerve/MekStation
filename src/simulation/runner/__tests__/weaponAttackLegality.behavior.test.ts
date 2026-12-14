/**
 * Focused live legality tests for SimulationRunner weapon attacks (A1, A2, A6e, A8a).
 *
 * Pinned MegaMek citations (`config/reference-policy/derivation.json`
 * `goalPins.megamek` = `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - A2 operability: `ComputeToHitIsImpossible.java:267-269`, `Entity.java:2296-2303`.
 * - A1 destroyed / location-destroyed / jammed mounts:
 *   `ComputeToHitIsImpossible.java:1983-1992`, `Mounted.java:763-771,1438-1446`,
 *   `Entity.java:13871-13943`.
 * - A6e duplicate / already-fired mounts: `Mounted.java:764,1439`.
 * - A8a per-mount torso vs leg arc, vehicle turret lock, hull-down, underwater:
 *   `ComputeToHitIsImpossible.java:607-609,694-708,1975-1980`,
 *   `ComputeArc.java:75,162-164,182-186`, `TurretFacing.java:62-64`,
 *   `Mek.java:2499-2504,2657-2667,2695-2700`, `Tank.java:1306-1308`.
 */

import { describe, expect, it } from '@jest/globals';

import type {
  IAttackDeclaredPayload,
  IAttackInvalidPayload,
  IAttackResolvedPayload,
} from '@/types/gameplay/GameSessionAttackEvents';
import type { IAmmoSlotState } from '@/types/gameplay/GameSessionInterfaces';

import { VehicleLocation } from '@/types/construction/UnitLocation';
import {
  Facing,
  FiringArc,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  LockState,
  MovementType,
  type IGameEvent,
  type IGameState,
  type IHex,
  type IHexGrid,
  type IMovementCapability,
  type IUnitGameState,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import {
  HULL_DOWN_FRONT_WEAPON_BLOCKED_REASON,
  HULL_DOWN_LEG_WEAPON_BLOCKED_REASON,
} from '@/utils/gameplay/hullDownRestrictions';
import { createVehicleCombatState } from '@/utils/gameplay/vehicleDamage';

import type {
  IAIPlayer,
  IAIUnitState,
  IAttackEvent,
  IMovementEvent,
  IPhysicalAttackEvent,
  IRetreatEvent,
} from '../../ai/IAIPlayer';
import type { IWeapon } from '../../ai/types';
import type { IViolation } from '../../invariants/types';

import { SeededRandom } from '../../core/SeededRandom';
import { InvariantRunner } from '../../invariants/InvariantRunner';
import { runAttackPhase } from '../phases/weaponAttack';
import { DEFAULT_COMPONENT_DAMAGE } from '../SimulationRunnerConstants';
import { toAIUnitState } from '../SimulationRunnerSupport';

class CountingRandom extends SeededRandom {
  public rollsConsumed = 0;

  constructor(private readonly fixedDie = 6) {
    super(0);
  }

  override next(): number {
    this.rollsConsumed++;
    return (this.fixedDie - 0.5) / 6;
  }
}

class ScriptedPayloadAI implements IAIPlayer {
  public readonly observedAttackers: IAIUnitState[] = [];
  public readonly observedEnemiesByAttacker = new Map<
    string,
    readonly IAIUnitState[]
  >();

  constructor(
    private readonly plans: Readonly<
      Record<
        string,
        Omit<IAttackEvent['payload'], 'attackerId'> & {
          readonly attackerId?: string;
        }
      >
    >,
  ) {}

  evaluateRetreat(): IRetreatEvent | null {
    return null;
  }

  playMovementPhase(
    _unit: IAIUnitState,
    _grid: IHexGrid,
    _capability: IMovementCapability,
  ): IMovementEvent | null {
    return null;
  }

  playAttackPhase(
    attacker: IAIUnitState,
    enemies: readonly IAIUnitState[],
  ): IAttackEvent | null {
    this.observedAttackers.push(attacker);
    this.observedEnemiesByAttacker.set(attacker.unitId, enemies);
    const plan = this.plans[attacker.unitId];
    if (!plan) return null;
    return {
      type: GameEventType.AttackDeclared,
      payload: {
        ...plan,
        attackerId: plan.attackerId ?? attacker.unitId,
      },
    };
  }

  playPhysicalAttackPhase(): IPhysicalAttackEvent | null {
    return null;
  }
}

function makeUnit(
  id: string,
  side: GameSide,
  position: { q: number; r: number },
  overrides: Partial<IUnitGameState> = {},
): IUnitGameState {
  return {
    id,
    unitType: UnitType.BATTLEMECH,
    side,
    position,
    facing: Facing.North,
    heat: 2,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {
      head: 9,
      center_torso: 47,
      center_torso_rear: 14,
      left_torso: 32,
      left_torso_rear: 10,
      right_torso: 32,
      right_torso_rear: 10,
      left_arm: 34,
      right_arm: 34,
      left_leg: 41,
      right_leg: 41,
    },
    structure: {
      head: 3,
      center_torso: 31,
      left_torso: 21,
      right_torso: 21,
      left_arm: 17,
      right_arm: 17,
      left_leg: 21,
      right_leg: 21,
    },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    hasRetreated: false,
    hasEjected: false,
    lockState: LockState.Pending,
    componentDamage: DEFAULT_COMPONENT_DAMAGE,
    prone: false,
    shutdown: false,
    pendingPSRs: [],
    damageThisPhase: 0,
    weaponsFiredThisTurn: [],
    gunnery: 4,
    piloting: 5,
    ...overrides,
  };
}

function makeMediumLaser(
  id: string,
  overrides: Partial<IWeapon> = {},
): IWeapon {
  return {
    id,
    name: 'Medium Laser',
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
    damage: 5,
    heat: 3,
    minRange: 0,
    ammoPerTon: -1,
    destroyed: false,
    location: 'center_torso',
    mountingArc: FiringArc.Front,
    ...overrides,
  };
}

function makeUltraAC5(id: string, overrides: Partial<IWeapon> = {}): IWeapon {
  return {
    id,
    name: 'Ultra AC/5',
    shortRange: 6,
    mediumRange: 13,
    longRange: 20,
    damage: 5,
    heat: 1,
    minRange: 0,
    ammoPerTon: 20,
    destroyed: false,
    location: 'right_torso',
    mountingArc: FiringArc.Front,
    firingModes: {
      kind: 'rate-of-fire',
      defaultModeId: 'single',
      modes: [
        { id: 'single', damage: 5, heat: 1, shotsPerTurn: 1 },
        { id: 'double', damage: 10, heat: 2, shotsPerTurn: 2 },
      ],
    },
    ...overrides,
  };
}

function makeTorpedo(id: string, overrides: Partial<IWeapon> = {}): IWeapon {
  return {
    id,
    name: 'SRT 4',
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
    damage: 8,
    heat: 3,
    minRange: 0,
    ammoPerTon: 25,
    ammoWeaponType: 'srt-4',
    destroyed: false,
    location: 'right_torso',
    mountingArc: FiringArc.Front,
    isTorpedo: true,
    ...overrides,
  };
}

function makeAmmoBin(weaponType: string, remainingRounds = 10): IAmmoSlotState {
  return {
    binId: `${weaponType}-bin-1`,
    weaponType,
    location: 'right_torso',
    remainingRounds,
    maxRounds: 20,
    isExplosive: true,
  };
}

function makeGrid(
  overrides: Readonly<Record<string, Partial<IHex>>> = {},
): IHexGrid {
  const hexes = new Map<string, IHex>();
  for (let q = -4; q <= 4; q++) {
    for (let r = -4; r <= 4; r++) {
      const key = `${q},${r}`;
      hexes.set(key, {
        coord: { q, r },
        occupantId: null,
        terrain: TerrainType.Clear,
        elevation: 0,
        ...(overrides[key] ?? {}),
      });
    }
  }
  return { config: { radius: 4 }, hexes };
}

function makeState(
  units: Readonly<Record<string, IUnitGameState>>,
  turn = 1,
): IGameState {
  return {
    gameId: 'runner-legal-test',
    status: GameStatus.Active,
    turn,
    phase: GamePhase.WeaponAttack,
    activationIndex: 0,
    units,
    turnEvents: [],
  };
}

function runScenario(options: {
  readonly state: IGameState;
  readonly weaponsByUnit?: ReadonlyMap<string, readonly IWeapon[]>;
  readonly plans: Readonly<
    Record<
      string,
      Omit<IAttackEvent['payload'], 'attackerId'> & {
        readonly attackerId?: string;
      }
    >
  >;
  readonly grid?: IHexGrid;
  readonly preExistingEvents?: readonly IGameEvent[];
  readonly fixedDie?: number;
}) {
  const random = new CountingRandom(options.fixedDie ?? 4);
  const botPlayer = new ScriptedPayloadAI(options.plans);
  const events: IGameEvent[] = [...(options.preExistingEvents ?? [])];
  const violations: IViolation[] = [];

  const result = runAttackPhase({
    state: options.state,
    botPlayer,
    grid: options.grid,
    invariantRunner: new InvariantRunner(),
    violations,
    events,
    gameId: options.state.gameId,
    random,
    weaponsByUnit: options.weaponsByUnit,
  });

  const newEvents = events.slice(options.preExistingEvents?.length ?? 0);
  return {
    result,
    events: newEvents,
    allEvents: events,
    random,
    botPlayer,
    violations,
  };
}

function invalidPayloads(
  events: readonly IGameEvent[],
): IAttackInvalidPayload[] {
  return events
    .filter((event) => event.type === GameEventType.AttackInvalid)
    .map((event) => event.payload as IAttackInvalidPayload);
}

function declaredPayloads(
  events: readonly IGameEvent[],
): IAttackDeclaredPayload[] {
  return events
    .filter((event) => event.type === GameEventType.AttackDeclared)
    .map((event) => event.payload as IAttackDeclaredPayload);
}

function resolvedPayloads(
  events: readonly IGameEvent[],
): IAttackResolvedPayload[] {
  return events
    .filter((event) => event.type === GameEventType.AttackResolved)
    .map((event) => event.payload as IAttackResolvedPayload);
}

describe('SimulationRunner weapon attack legality (A1 / A2 / A6e / A8a)', () => {
  describe('A1 — live hydrated mount legality, stale state, duplicated names, and zero side effects', () => {
    it('rejects weapons in destroyedLocations while firing sibling mounts sharing the same name', () => {
      const mlRightArm = makeMediumLaser('medium-laser-0', {
        location: 'RIGHT_ARM',
        mountingArcs: [FiringArc.Front, FiringArc.Right],
      });
      const mlLeftArm = makeMediumLaser('medium-laser-1', {
        location: 'LEFT_ARM',
        mountingArcs: [FiringArc.Front, FiringArc.Left],
      });

      const attacker = makeUnit(
        'p1',
        GameSide.Player,
        { q: 0, r: 0 },
        {
          destroyedLocations: ['right_arm'],
        },
      );
      const target = makeUnit('e1', GameSide.Opponent, { q: 0, r: -2 });

      // toAIUnitState marks only the destroyed-location mount destroyed.
      const aiSnapshot = toAIUnitState(attacker, [mlRightArm, mlLeftArm]);
      expect(
        aiSnapshot.weapons.map((w) => ({ id: w.id, destroyed: w.destroyed })),
      ).toEqual([
        { id: 'medium-laser-0', destroyed: true },
        { id: 'medium-laser-1', destroyed: false },
      ]);

      const { events, result } = runScenario({
        state: makeState({ p1: attacker, e1: target }),
        weaponsByUnit: new Map([
          ['p1', [mlRightArm, mlLeftArm]],
          ['e1', []],
        ]),
        plans: {
          p1: {
            targetId: 'e1',
            weapons: ['medium-laser-0', 'medium-laser-1'],
          },
        },
      });

      expect(invalidPayloads(events)).toEqual([
        expect.objectContaining({
          attackerId: 'p1',
          targetId: 'e1',
          weaponId: 'medium-laser-0',
          reason: 'WeaponDestroyed',
        }),
      ]);
      expect(declaredPayloads(events).map((p) => p.weapons)).toEqual([
        ['medium-laser-1'],
      ]);
      expect(resolvedPayloads(events).map((p) => p.weaponId)).toEqual([
        'medium-laser-1',
      ]);
      expect(result.units['p1'].weaponsFiredThisTurn).toEqual([
        'medium-laser-1',
      ]);
    });

    it('matches destroyedLocations via weaponLocationById and rejects destroyedEquipment by mount ID without blocking sibling', () => {
      const mlUnlocated = makeMediumLaser('medium-laser-0', {
        location: undefined,
      });
      const mlEquipDestroyed = makeMediumLaser('medium-laser-1', {
        location: 'left_torso',
      });
      const mlIntact = makeMediumLaser('medium-laser-2', {
        location: 'center_torso',
      });

      const attacker = makeUnit(
        'p1',
        GameSide.Player,
        { q: 0, r: 0 },
        {
          destroyedLocations: ['right_torso_rear'],
          destroyedEquipment: ['medium-laser-1'],
          weaponLocationById: { 'medium-laser-0': 'RT' },
        },
      );
      const target = makeUnit('e1', GameSide.Opponent, { q: 0, r: -2 });

      const { events } = runScenario({
        state: makeState({ p1: attacker, e1: target }),
        weaponsByUnit: new Map([
          ['p1', [mlUnlocated, mlEquipDestroyed, mlIntact]],
          ['e1', []],
        ]),
        plans: {
          p1: {
            targetId: 'e1',
            weapons: ['medium-laser-0', 'medium-laser-1', 'medium-laser-2'],
          },
        },
      });

      expect(invalidPayloads(events)).toEqual([
        expect.objectContaining({
          weaponId: 'medium-laser-0',
          reason: 'WeaponDestroyed',
        }),
        expect.objectContaining({
          weaponId: 'medium-laser-1',
          reason: 'WeaponDestroyed',
        }),
      ]);
      expect(declaredPayloads(events).map((p) => p.weapons)).toEqual([
        ['medium-laser-2'],
      ]);
    });

    it('rejects jammed Sandblaster UAC before rolling any dice, consuming ammo/heat/damage, and keeps sibling UAC legal', () => {
      const uacJammed = makeUltraAC5('uac-5-0', { location: 'right_torso' });
      const uacLegal = makeUltraAC5('uac-5-1', { location: 'left_torso' });
      const ammoBin = makeAmmoBin('uac-5', 10);

      const attacker = makeUnit(
        'p1',
        GameSide.Player,
        { q: 0, r: 0 },
        {
          abilities: ['sandblaster'],
          jammedWeapons: ['uac-5-0'],
          ammoState: { [ammoBin.binId]: ammoBin },
        },
      );
      const target = makeUnit('e1', GameSide.Opponent, { q: 0, r: -2 });

      // AI snapshot hides jammed mount while keeping sibling available.
      const aiSnapshot = toAIUnitState(attacker, [uacJammed, uacLegal]);
      expect(
        aiSnapshot.weapons.map((w) => ({ id: w.id, destroyed: w.destroyed })),
      ).toEqual([
        { id: 'uac-5-0', destroyed: true },
        { id: 'uac-5-1', destroyed: false },
      ]);

      // Rejecting jammed mount alone consumes ZERO dice, ammo, heat, or damage!
      const jammedOnly = runScenario({
        state: makeState({ p1: attacker, e1: target }),
        weaponsByUnit: new Map([
          ['p1', [uacJammed, uacLegal]],
          ['e1', []],
        ]),
        plans: {
          p1: {
            targetId: 'e1',
            weapons: ['uac-5-0'],
            weaponModes: { 'uac-5-0': 'double' },
          },
        },
      });

      expect(invalidPayloads(jammedOnly.events)).toEqual([
        expect.objectContaining({
          weaponId: 'uac-5-0',
          reason: 'WeaponJammed',
        }),
      ]);
      expect(jammedOnly.random.rollsConsumed).toBe(0);
      expect(jammedOnly.result.units['p1'].heat).toBe(attacker.heat);
      expect(jammedOnly.result.units['p1'].weaponsFiredThisTurn).toEqual([]);
      expect(
        jammedOnly.result.units['p1'].ammoState?.[ammoBin.binId]
          ?.remainingRounds,
      ).toBe(10);
      expect(jammedOnly.result.units['e1'].damageThisPhase).toBe(0);

      // Destroyed location takes precedence over jammed on the same mount.
      const destroyedAndJammed = runScenario({
        state: makeState({
          p1: { ...attacker, destroyedLocations: ['right_torso'] },
          e1: target,
        }),
        weaponsByUnit: new Map([
          ['p1', [uacJammed]],
          ['e1', []],
        ]),
        plans: {
          p1: { targetId: 'e1', weapons: ['uac-5-0'] },
        },
      });
      expect(invalidPayloads(destroyedAndJammed.events)).toEqual([
        expect.objectContaining({
          weaponId: 'uac-5-0',
          reason: 'WeaponDestroyed',
        }),
      ]);
      expect(destroyedAndJammed.random.rollsConsumed).toBe(0);
    });
    it('prevents a stale mount from firing when an earlier attacker in the same phase destroys its location', () => {
      const mlRightArm = makeMediumLaser('medium-laser-0', {
        location: 'RIGHT_ARM',
        mountingArcs: [FiringArc.Front, FiringArc.Right],
      });
      const mlLeftArm = makeMediumLaser('medium-laser-1', {
        location: 'LEFT_ARM',
        mountingArcs: [FiringArc.Front, FiringArc.Left],
      });
      const heavyGun: IWeapon = {
        id: 'ac-20-0',
        name: 'AC/20',
        shortRange: 3,
        mediumRange: 6,
        longRange: 9,
        damage: 20,
        heat: 7,
        minRange: 0,
        ammoPerTon: 5,
        destroyed: false,
        location: 'right_torso',
        mountingArc: FiringArc.Front,
      };
      // p1 hits e1 on roll 10 (fixedDie 5 -> 2d6=10 -> left_arm on BT front table) and destroys e1's left_arm.
      const p1 = makeUnit(
        'p1',
        GameSide.Player,
        { q: 0, r: 0 },
        {
          facing: Facing.North,
        },
      );
      const e1 = makeUnit(
        'e1',
        GameSide.Opponent,
        { q: 0, r: -2 },
        {
          facing: Facing.South,
          armor: {
            head: 9,
            center_torso: 47,
            center_torso_rear: 14,
            left_torso: 32,
            left_torso_rear: 10,
            right_torso: 32,
            right_torso_rear: 10,
            left_arm: 1,
            right_arm: 34,
            left_leg: 41,
            right_leg: 41,
          },
          structure: {
            head: 3,
            center_torso: 31,
            left_torso: 21,
            right_torso: 21,
            left_arm: 1,
            right_arm: 17,
            left_leg: 21,
            right_leg: 21,
          },
        },
      );

      const { events, result, botPlayer } = runScenario({
        state: makeState({ p1, e1 }),
        fixedDie: 5, // 2d6 = 10 -> Left Arm hit location on front table
        weaponsByUnit: new Map([
          ['p1', [heavyGun]],
          ['e1', [mlRightArm, mlLeftArm]],
        ]),
        plans: {
          p1: { targetId: 'e1', weapons: ['ac-20-0'] },
          e1: {
            targetId: 'p1',
            weapons: ['medium-laser-1', 'medium-laser-0'],
          },
        },
      });

      expect(result.units['e1'].destroyedLocations).toContain('left_arm');
      const e1AiView = botPlayer.observedAttackers.find(
        (u) => u.unitId === 'e1',
      );
      expect(
        e1AiView?.weapons.map((w) => ({ id: w.id, destroyed: w.destroyed })),
      ).toEqual([
        { id: 'medium-laser-0', destroyed: false },
        { id: 'medium-laser-1', destroyed: true },
      ]);
      expect(
        invalidPayloads(events).filter((p) => p.attackerId === 'e1'),
      ).toEqual([
        expect.objectContaining({
          attackerId: 'e1',
          targetId: 'p1',
          weaponId: 'medium-laser-1',
          reason: 'WeaponDestroyed',
        }),
      ]);
      expect(
        declaredPayloads(events)
          .filter((p) => p.attackerId === 'e1')
          .map((p) => p.weapons),
      ).toEqual([['medium-laser-0']]);
    });
  });

  describe('A2 — operability single-owner checks', () => {
    it('prevents inoperable attackers from declaring and keeps shutdown enemies targetable while filtering exited enemies', () => {
      const ml = makeMediumLaser('medium-laser-0');
      const target = makeUnit('e1', GameSide.Opponent, { q: 0, r: -2 });

      for (const patch of [
        { shutdown: true },
        { pilotConscious: false },
        { destroyed: true },
        { hasRetreated: true },
        { hasEjected: true },
      ] as const) {
        const attacker = makeUnit('p1', GameSide.Player, { q: 0, r: 0 }, patch);
        const { events, random } = runScenario({
          state: makeState({ p1: attacker, e1: target }),
          weaponsByUnit: new Map([
            ['p1', [ml]],
            ['e1', []],
          ]),
          plans: { p1: { targetId: 'e1', weapons: ['medium-laser-0'] } },
        });
        expect(events).toEqual([]);
        expect(random.rollsConsumed).toBe(0);
      }

      // Shutdown enemy remains in enemyUnits; retreated/ejected enemies are filtered out.
      const attacker = makeUnit('p1', GameSide.Player, { q: 0, r: 0 });
      const shutdownEnemy = makeUnit(
        'e-shut',
        GameSide.Opponent,
        { q: 0, r: -2 },
        { shutdown: true },
      );
      const retreatedEnemy = makeUnit(
        'e-ret',
        GameSide.Opponent,
        { q: 1, r: -2 },
        { hasRetreated: true },
      );
      const ejectedEnemy = makeUnit(
        'e-ej',
        GameSide.Opponent,
        { q: -1, r: -2 },
        { hasEjected: true },
      );
      const { botPlayer } = runScenario({
        state: makeState({
          p1: attacker,
          'e-shut': shutdownEnemy,
          'e-ret': retreatedEnemy,
          'e-ej': ejectedEnemy,
        }),
        weaponsByUnit: new Map([['p1', [ml]]]),
        plans: {},
      });
      expect(
        botPlayer.observedEnemiesByAttacker
          .get('p1')
          ?.map((enemy) => enemy.unitId),
      ).toEqual(['e-shut']);
    });
  });

  describe('A6e — duplicate installation IDs vs duplicated names and already-declared mounts', () => {
    it('fires a duplicated installation ID once and rejects the repeat with zero extra side effects', () => {
      const ml0 = makeMediumLaser('medium-laser-0');
      const ml1 = makeMediumLaser('medium-laser-1');
      const attacker = makeUnit('p1', GameSide.Player, { q: 0, r: 0 });
      const target = makeUnit('e1', GameSide.Opponent, { q: 0, r: -2 });

      // Duplicate installation ID: ['medium-laser-0', 'medium-laser-0']
      const dupRun = runScenario({
        state: makeState({ p1: attacker, e1: target }),
        weaponsByUnit: new Map([
          ['p1', [ml0, ml1]],
          ['e1', []],
        ]),
        plans: {
          p1: {
            targetId: 'e1',
            weapons: ['medium-laser-0', 'medium-laser-0'],
          },
        },
      });

      expect(declaredPayloads(dupRun.events).map((p) => p.weapons)).toEqual([
        ['medium-laser-0'],
      ]);
      expect(resolvedPayloads(dupRun.events)).toHaveLength(1);
      expect(invalidPayloads(dupRun.events)).toEqual([
        expect.objectContaining({
          attackerId: 'p1',
          targetId: 'e1',
          weaponId: 'medium-laser-0',
          reason: 'InvalidTarget',
          details: expect.stringContaining('Duplicate weapon instance'),
        }),
      ]);
      expect(dupRun.result.units['p1'].weaponsFiredThisTurn).toEqual([
        'medium-laser-0',
      ]);

      // Distinct installation IDs with identical display name: both fire!
      const distinctSameName = runScenario({
        state: makeState({ p1: attacker, e1: target }),
        weaponsByUnit: new Map([
          ['p1', [ml0, ml1]],
          ['e1', []],
        ]),
        plans: {
          p1: {
            targetId: 'e1',
            weapons: ['medium-laser-0', 'medium-laser-1'],
          },
        },
      });
      expect(invalidPayloads(distinctSameName.events)).toEqual([]);
      expect(
        declaredPayloads(distinctSameName.events).map((p) => p.weapons),
      ).toEqual([['medium-laser-0'], ['medium-laser-1']]);
      expect(resolvedPayloads(distinctSameName.events)).toHaveLength(2);
    });

    it('rejects a weapon already declared earlier in the same turn with zero dice or state changes', () => {
      const ml0 = makeMediumLaser('medium-laser-0');
      const attacker = makeUnit('p1', GameSide.Player, { q: 0, r: 0 });
      const target = makeUnit('e1', GameSide.Opponent, { q: 0, r: -2 });
      const priorDeclared: IGameEvent = {
        id: 'evt-prior',
        gameId: 'runner-legal-test',
        sequence: 0,
        type: GameEventType.AttackDeclared,
        turn: 1,
        phase: GamePhase.WeaponAttack,
        timestamp: '2026-01-01T00:00:00.000Z',
        actorId: 'p1',
        payload: {
          attackerId: 'p1',
          targetId: 'e1',
          weapons: ['medium-laser-0'],
          toHitNumber: 4,
          modifiers: [],
        },
      };

      const { events, random, result } = runScenario({
        state: makeState({ p1: attacker, e1: target }, 1),
        weaponsByUnit: new Map([
          ['p1', [ml0]],
          ['e1', []],
        ]),
        preExistingEvents: [priorDeclared],
        plans: {
          p1: { targetId: 'e1', weapons: ['medium-laser-0'] },
        },
      });

      expect(declaredPayloads(events)).toEqual([]);
      expect(invalidPayloads(events)).toEqual([
        expect.objectContaining({
          weaponId: 'medium-laser-0',
          reason: 'InvalidTarget',
          details: expect.stringContaining('already been declared this turn'),
        }),
      ]);
      expect(random.rollsConsumed).toBe(0);
      expect(result.units['e1'].damageThisPhase).toBe(0);
    });
  });

  describe('A8a — per-mount torso vs leg arc, vehicle arcs, hull-down, water, and absent metadata', () => {
    it('enforces front/rear mount arcs and distinguishes twisted torso/arm mounts from untwisted leg mounts', () => {
      const ctFront = makeMediumLaser('ct-ml', {
        location: 'center_torso',
        mountingArc: FiringArc.Front,
      });
      const ctRear = makeMediumLaser('ct-rear-ml', {
        location: 'center_torso',
        mountingArc: FiringArc.Rear,
      });
      const rightArm = makeMediumLaser('ra-ml', {
        location: 'right_arm',
        mountingArc: undefined,
        mountingArcs: [FiringArc.Front, FiringArc.Right],
      });
      const leftLeg = makeMediumLaser('ll-ml', {
        location: 'left_leg',
        mountingArc: FiringArc.Front,
      });

      // (0,0) facing North, torso twisted to Northeast:
      // - Target at (2,-1) (90°): Front of NE torso, Right of North legs.
      //   ct-ml & ra-ml FIRE; ll-ml & ct-rear-ml are OutOfArc!
      const twistedAttacker = makeUnit(
        'p1',
        GameSide.Player,
        { q: 0, r: 0 },
        {
          facing: Facing.North,
          secondaryFacing: Facing.Northeast,
          torsoTwist: 'left',
        },
      );
      const rightOfLegsTarget = makeUnit('e1', GameSide.Opponent, {
        q: 2,
        r: -1,
      });

      const twistedRun = runScenario({
        state: makeState({ p1: twistedAttacker, e1: rightOfLegsTarget }),
        weaponsByUnit: new Map([
          ['p1', [ctFront, ctRear, rightArm, leftLeg]],
          ['e1', []],
        ]),
        plans: {
          p1: {
            targetId: 'e1',
            weapons: ['ct-ml', 'ct-rear-ml', 'ra-ml', 'll-ml'],
          },
        },
      });

      expect(declaredPayloads(twistedRun.events).map((p) => p.weapons)).toEqual(
        [['ct-ml'], ['ra-ml']],
      );
      expect(invalidPayloads(twistedRun.events)).toEqual([
        expect.objectContaining({ weaponId: 'ct-rear-ml', reason: 'OutOfArc' }),
        expect.objectContaining({ weaponId: 'll-ml', reason: 'OutOfArc' }),
      ]);

      // Target at (-2,0) (300°): Front of North legs, Left of NE torso.
      // ll-ml FIRES; ct-ml is OutOfArc!
      const nwTarget = makeUnit('e1', GameSide.Opponent, { q: -2, r: 0 });
      const legFrontRun = runScenario({
        state: makeState({ p1: twistedAttacker, e1: nwTarget }),
        weaponsByUnit: new Map([
          ['p1', [ctFront, leftLeg]],
          ['e1', []],
        ]),
        plans: {
          p1: { targetId: 'e1', weapons: ['ct-ml', 'll-ml'] },
        },
      });
      expect(
        declaredPayloads(legFrontRun.events).map((p) => p.weapons),
      ).toEqual([['ll-ml']]);
      expect(invalidPayloads(legFrontRun.events)).toEqual([
        expect.objectContaining({ weaponId: 'ct-ml', reason: 'OutOfArc' }),
      ]);

      // Prone Mech locks torso facing to primary facing (cannot use secondaryFacing).
      const proneRun = runScenario({
        state: makeState({
          p1: { ...twistedAttacker, prone: true },
          e1: rightOfLegsTarget,
        }),
        weaponsByUnit: new Map([
          ['p1', [ctFront]],
          ['e1', []],
        ]),
        plans: { p1: { targetId: 'e1', weapons: ['ct-ml'] } },
      });
      expect(declaredPayloads(proneRun.events)).toEqual([]);
      expect(invalidPayloads(proneRun.events)).toEqual([
        expect.objectContaining({ weaponId: 'ct-ml', reason: 'OutOfArc' }),
      ]);
      expect(proneRun.random.rollsConsumed).toBe(0);
    });

    it('enforces live vehicle turret lock, chassis mount arcs, and sponson arcs', () => {
      const turretLaser = makeMediumLaser('turret-ml', {
        location: VehicleLocation.TURRET,
        vehicleMountLocation: VehicleLocation.TURRET,
        vehicleIsTurretMounted: true,
        mountingArc: undefined,
        mountingArcs: [
          FiringArc.Front,
          FiringArc.Left,
          FiringArc.Right,
          FiringArc.Rear,
        ],
      });
      const leftChassisLaser = makeMediumLaser('left-hull-ml', {
        location: VehicleLocation.LEFT,
        vehicleMountLocation: VehicleLocation.LEFT,
        vehicleIsTurretMounted: false,
        mountingArc: undefined,
        mountingArcs: undefined,
      });
      const armor: Partial<Record<VehicleLocation, number>> = {
        [VehicleLocation.FRONT]: 30,
        [VehicleLocation.LEFT]: 20,
        [VehicleLocation.RIGHT]: 20,
        [VehicleLocation.REAR]: 15,
        [VehicleLocation.TURRET]: 25,
      };
      const structure: Partial<Record<VehicleLocation, number>> = {
        [VehicleLocation.FRONT]: 10,
        [VehicleLocation.LEFT]: 10,
        [VehicleLocation.RIGHT]: 10,
        [VehicleLocation.REAR]: 10,
        [VehicleLocation.TURRET]: 10,
      };
      const baseVehicleCombat = createVehicleCombatState({
        unitId: 'v1',
        motionType: GroundMotionType.TRACKED,
        turretType: TurretType.SINGLE,
        originalCruiseMP: 4,
        armor,
        structure,
      });

      const rearTarget = makeUnit('e1', GameSide.Opponent, { q: 0, r: 2 });

      // Unlocked turret fires into rear arc; left chassis mount is OutOfArc.
      const unlockedVehicle = makeUnit(
        'v1',
        GameSide.Player,
        { q: 0, r: 0 },
        {
          unitType: UnitType.VEHICLE,
          facing: Facing.North,
          secondaryFacing: Facing.Northeast, // ignored for vehicles
          combatState: { kind: 'vehicle', state: baseVehicleCombat },
        },
      );
      const unlockedRun = runScenario({
        state: makeState({ v1: unlockedVehicle, e1: rearTarget }),
        weaponsByUnit: new Map([
          ['v1', [turretLaser, leftChassisLaser]],
          ['e1', []],
        ]),
        plans: {
          v1: { targetId: 'e1', weapons: ['turret-ml', 'left-hull-ml'] },
        },
      });
      expect(
        declaredPayloads(unlockedRun.events).map((p) => p.weapons),
      ).toEqual([['turret-ml']]);
      expect(invalidPayloads(unlockedRun.events)).toEqual([
        expect.objectContaining({
          weaponId: 'left-hull-ml',
          reason: 'OutOfArc',
        }),
      ]);

      // Locked turret restricts even pre-hydrated 360-degree turret weapon to Front only.
      const lockedVehicle: IUnitGameState = {
        ...unlockedVehicle,
        combatState: {
          kind: 'vehicle',
          state: {
            ...baseVehicleCombat,
            turretLock: { primaryLocked: true, secondaryLocked: false },
            motive: { ...baseVehicleCombat.motive, turretLocked: true },
          },
        },
      };
      const lockedRun = runScenario({
        state: makeState({ v1: lockedVehicle, e1: rearTarget }),
        weaponsByUnit: new Map([
          ['v1', [turretLaser]],
          ['e1', []],
        ]),
        plans: { v1: { targetId: 'e1', weapons: ['turret-ml'] } },
      });
      expect(declaredPayloads(lockedRun.events)).toEqual([]);
      expect(invalidPayloads(lockedRun.events)).toEqual([
        expect.objectContaining({ weaponId: 'turret-ml', reason: 'OutOfArc' }),
      ]);
      expect(lockedRun.random.rollsConsumed).toBe(0);

      // Left sponson [Front, Left] covers Left (-2,2) and Front (0,-2), rejects Right (2,-1) and Rear (0,2).
      const leftSponsonLaser = makeMediumLaser('left-sponson-ml', {
        location: VehicleLocation.LEFT,
        vehicleMountLocation: VehicleLocation.LEFT,
        vehicleIsTurretMounted: false,
        mountingArc: undefined,
        mountingArcs: [FiringArc.Front, FiringArc.Left],
      });
      const sponsonLeftTarget = makeUnit('e-left', GameSide.Opponent, {
        q: -2,
        r: 2,
      });
      const sponsonRightTarget = makeUnit('e-right', GameSide.Opponent, {
        q: 2,
        r: -1,
      });
      const sponsonRun = runScenario({
        state: makeState({
          v1: unlockedVehicle,
          'e-left': sponsonLeftTarget,
          'e-right': sponsonRightTarget,
        }),
        weaponsByUnit: new Map([
          ['v1', [leftSponsonLaser]],
          ['e-left', []],
          ['e-right', []],
        ]),
        plans: {
          v1: { targetId: 'e-left', weapons: ['left-sponson-ml'] },
        },
      });
      expect(invalidPayloads(sponsonRun.events)).toEqual([]);
      expect(declaredPayloads(sponsonRun.events).map((p) => p.weapons)).toEqual(
        [['left-sponson-ml']],
      );

      const sponsonRightRun = runScenario({
        state: makeState({
          v1: unlockedVehicle,
          'e-right': sponsonRightTarget,
        }),
        weaponsByUnit: new Map([
          ['v1', [leftSponsonLaser]],
          ['e-right', []],
        ]),
        plans: {
          v1: { targetId: 'e-right', weapons: ['left-sponson-ml'] },
        },
      });
      expect(declaredPayloads(sponsonRightRun.events)).toEqual([]);
      expect(invalidPayloads(sponsonRightRun.events)).toEqual([
        expect.objectContaining({
          weaponId: 'left-sponson-ml',
          reason: 'OutOfArc',
        }),
      ]);
      expect(sponsonRightRun.random.rollsConsumed).toBe(0);
    });

    it('blocks hull-down Mech leg weapons and hull-down Vehicle direct front weapons while allowing torso/turret/indirect', () => {
      const legLaser = makeMediumLaser('ll-ml', { location: 'left_leg' });
      const torsoLaser = makeMediumLaser('ct-ml', { location: 'center_torso' });
      const hullDownMech = makeUnit(
        'p1',
        GameSide.Player,
        { q: 0, r: 0 },
        {
          hullDown: true,
        },
      );
      const target = makeUnit('e1', GameSide.Opponent, { q: 0, r: -2 });

      const mechRun = runScenario({
        state: makeState({ p1: hullDownMech, e1: target }),
        weaponsByUnit: new Map([
          ['p1', [legLaser, torsoLaser]],
          ['e1', []],
        ]),
        plans: { p1: { targetId: 'e1', weapons: ['ll-ml', 'ct-ml'] } },
      });
      expect(invalidPayloads(mechRun.events)).toEqual([
        expect.objectContaining({
          weaponId: 'll-ml',
          reason: 'InvalidTarget',
          details: HULL_DOWN_LEG_WEAPON_BLOCKED_REASON,
        }),
      ]);
      expect(declaredPayloads(mechRun.events).map((p) => p.weapons)).toEqual([
        ['ct-ml'],
      ]);

      // Hull-down vehicle blocks direct front weapon, allows turret weapon & indirect front LRM.
      const frontDirectLaser = makeMediumLaser('front-ml', {
        location: VehicleLocation.FRONT,
        vehicleMountLocation: VehicleLocation.FRONT,
        vehicleIsTurretMounted: false,
      });
      const frontIndirectLrm: IWeapon = {
        id: 'lrm-10-0',
        name: 'LRM 10',
        shortRange: 7,
        mediumRange: 14,
        longRange: 21,
        damage: 10,
        heat: 4,
        minRange: 6,
        ammoPerTon: 12,
        destroyed: false,
        location: VehicleLocation.FRONT,
        vehicleMountLocation: VehicleLocation.FRONT,
        vehicleIsTurretMounted: false,
        mountingArc: FiringArc.Front,
      };
      const turretLaser = makeMediumLaser('turret-ml', {
        location: VehicleLocation.TURRET,
        vehicleMountLocation: VehicleLocation.TURRET,
        vehicleIsTurretMounted: true,
        mountingArc: undefined,
        mountingArcs: [
          FiringArc.Front,
          FiringArc.Left,
          FiringArc.Right,
          FiringArc.Rear,
        ],
      });
      const hullDownVehicle = makeUnit(
        'v1',
        GameSide.Player,
        { q: 0, r: 0 },
        {
          unitType: UnitType.VEHICLE,
          hullDown: true,
          combatState: {
            kind: 'vehicle',
            state: createVehicleCombatState({
              unitId: 'v1',
              motionType: GroundMotionType.TRACKED,
              turretType: TurretType.SINGLE,
              originalCruiseMP: 4,
              armor: {},
              structure: {},
            }),
          },
        },
      );
      const vehicleRun = runScenario({
        state: makeState({ v1: hullDownVehicle, e1: target }),
        weaponsByUnit: new Map([
          ['v1', [frontDirectLaser, frontIndirectLrm, turretLaser]],
          ['e1', []],
        ]),
        plans: {
          v1: {
            targetId: 'e1',
            weapons: ['front-ml', 'lrm-10-0', 'turret-ml'],
            weaponModes: { 'lrm-10-0': 'Indirect' },
          },
        },
      });
      expect(invalidPayloads(vehicleRun.events)).toEqual([
        expect.objectContaining({
          weaponId: 'front-ml',
          reason: 'InvalidTarget',
          details: HULL_DOWN_FRONT_WEAPON_BLOCKED_REASON,
        }),
      ]);
      expect(declaredPayloads(vehicleRun.events).map((p) => p.weapons)).toEqual(
        [['lrm-10-0'], ['turret-ml']],
      );
    });

    it('enforces underwater and torpedo rules with zero side effects on rejection', () => {
      const torpedo = makeTorpedo('srt-4-0');
      const laser = makeMediumLaser('medium-laser-0');
      const srtBin = makeAmmoBin('srt-4', 10);

      const attacker = makeUnit(
        'p1',
        GameSide.Player,
        { q: 0, r: 0 },
        {
          ammoState: { [srtBin.binId]: srtBin },
        },
      );
      const target = makeUnit('e1', GameSide.Opponent, { q: 0, r: -2 });

      // 1. Torpedo on clear dry land -> rejected, 0 dice/ammo/heat.
      const dryRun = runScenario({
        state: makeState({ p1: attacker, e1: target }),
        grid: makeGrid(),
        weaponsByUnit: new Map([
          ['p1', [torpedo]],
          ['e1', []],
        ]),
        plans: { p1: { targetId: 'e1', weapons: ['srt-4-0'] } },
      });
      expect(invalidPayloads(dryRun.events)).toEqual([
        expect.objectContaining({
          weaponId: 'srt-4-0',
          reason: 'InvalidTarget',
          details: 'Weapon can only fire underwater.',
        }),
      ]);
      expect(dryRun.random.rollsConsumed).toBe(0);
      expect(
        dryRun.result.units['p1'].ammoState?.[srtBin.binId]?.remainingRounds,
      ).toBe(10);

      // 2. Torpedo path crosses dry land between two water hexes -> rejected.
      const brokenWaterGrid = makeGrid({
        '0,0': { terrain: 'water:1' },
        '0,-1': { terrain: TerrainType.Clear },
        '0,-2': { terrain: 'water:1' },
      });
      const brokenPathRun = runScenario({
        state: makeState({ p1: attacker, e1: target }),
        grid: brokenWaterGrid,
        weaponsByUnit: new Map([
          ['p1', [torpedo]],
          ['e1', []],
        ]),
        plans: { p1: { targetId: 'e1', weapons: ['srt-4-0'] } },
      });
      expect(invalidPayloads(brokenPathRun.events)).toEqual([
        expect.objectContaining({
          weaponId: 'srt-4-0',
          reason: 'InvalidTarget',
          details: 'Torpedo path leaves water.',
        }),
      ]);
      expect(brokenPathRun.random.rollsConsumed).toBe(0);

      // 3. Full depth-2 underwater channel: torpedo FIRES, non-torpedo laser is rejected!
      const underwaterGrid = makeGrid({
        '0,0': { terrain: 'water:2' },
        '0,-1': { terrain: 'water:2' },
        '0,-2': { terrain: 'water:2' },
      });
      const underwaterRun = runScenario({
        state: makeState({ p1: attacker, e1: target }),
        grid: underwaterGrid,
        weaponsByUnit: new Map([
          ['p1', [torpedo, laser]],
          ['e1', []],
        ]),
        plans: {
          p1: { targetId: 'e1', weapons: ['medium-laser-0', 'srt-4-0'] },
        },
      });
      expect(invalidPayloads(underwaterRun.events)).toEqual([
        expect.objectContaining({
          weaponId: 'medium-laser-0',
          reason: 'InvalidTarget',
          details: 'Target underwater, but not weapon.',
        }),
      ]);
      expect(
        declaredPayloads(underwaterRun.events).map((p) => p.weapons),
      ).toEqual([['srt-4-0']]);
    });

    it('preserves original permissive behavior when weapon mount arc metadata is absent', () => {
      const legacyWeapon: IWeapon = {
        id: 'legacy-ml-0',
        name: 'Medium Laser',
        shortRange: 3,
        mediumRange: 6,
        longRange: 9,
        damage: 5,
        heat: 3,
        minRange: 0,
        ammoPerTon: -1,
        destroyed: false,
      };
      const attacker = makeUnit(
        'p1',
        GameSide.Player,
        { q: 0, r: 0 },
        {
          facing: Facing.North,
        },
      );
      const rearTarget = makeUnit('e1', GameSide.Opponent, { q: 0, r: 2 });

      const { events } = runScenario({
        state: makeState({ p1: attacker, e1: rearTarget }),
        weaponsByUnit: new Map([
          ['p1', [legacyWeapon]],
          ['e1', []],
        ]),
        plans: { p1: { targetId: 'e1', weapons: ['legacy-ml-0'] } },
      });

      expect(invalidPayloads(events)).toEqual([]);
      expect(declaredPayloads(events).map((p) => p.weapons)).toEqual([
        ['legacy-ml-0'],
      ]);
    });
  });

  describe('Target assignment & primary/secondary declaration assessment', () => {
    it('does not charge secondary target penalty when the only weapon assigned to the front target is rejected', () => {
      const blockedFrontMl = makeMediumLaser('ml-blocked', {
        location: 'left_leg',
        mountingArc: FiringArc.Front,
      });
      const legalSideArmMl = makeMediumLaser('ml-legal', {
        location: 'right_arm',
        mountingArc: undefined,
        mountingArcs: [FiringArc.Front, FiringArc.Right],
      });
      const attacker = makeUnit(
        'p1',
        GameSide.Player,
        { q: 0, r: 0 },
        {
          facing: Facing.North,
          hullDown: true,
        },
      );
      const frontTarget = makeUnit('e-front', GameSide.Opponent, {
        q: 0,
        r: -2,
      });
      const sideTarget = makeUnit('e-side', GameSide.Opponent, {
        q: 2,
        r: -1,
      });

      const { events } = runScenario({
        state: makeState({
          p1: attacker,
          'e-front': frontTarget,
          'e-side': sideTarget,
        }),
        weaponsByUnit: new Map([
          ['p1', [blockedFrontMl, legalSideArmMl]],
          ['e-front', []],
          ['e-side', []],
        ]),
        plans: {
          p1: {
            targetId: 'e-front',
            weapons: ['ml-blocked', 'ml-legal'],
            weaponTargets: {
              'ml-blocked': 'e-front',
              'ml-legal': 'e-side',
            },
          },
        },
      });

      expect(invalidPayloads(events)).toEqual([
        expect.objectContaining({
          targetId: 'e-front',
          weaponId: 'ml-blocked',
          reason: 'InvalidTarget',
          details: HULL_DOWN_LEG_WEAPON_BLOCKED_REASON,
        }),
      ]);
      const declared = declaredPayloads(events);
      expect(declared).toHaveLength(1);
      expect(declared[0].targetId).toBe('e-side');
      expect(declared[0].toHitNumber).toBe(4);
      expect(
        declared[0].modifiers.some((m) =>
          m.name.toLowerCase().includes('secondary'),
        ),
      ).toBe(false);
    });
  });
});
