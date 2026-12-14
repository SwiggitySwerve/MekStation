/**
 * Narrow behavior regression suite for SimulationRunner attack seams 1, 2, 5, and 6:
 * - Seam 1: Blocked LOS (and jammed weapon) in `buildWeaponAttackShotContext` must
 *   reject with zero RNG consumed before Sandblaster rate-of-fire dice.
 * - Seam 2: `validateDeclaredAttackTarget` delegates target on-field operability
 *   to `unitOperability.ts`, preserving disabled/withdrawing-on-field legality,
 *   off-field/invalid rejections, precedence, and legal sibling resolution.
 * - Seam 5: Obsolete scalar helper `isTargetInAttackerFrontArc` stays removed
 *   from `weaponAttackC3.ts` while preserving live compatibility exports.
 * - Seam 6: `runAttackPhase` refreshes live ally/enemy `IAIUnitState` snapshots
 *   before each acting unit's action rather than reusing a pre-phase snapshot.
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`
 * = `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - Seam 1: `ComputeToHitIsImpossible.java:532-535`, `WeaponHandler.java:982-989,1128,2359-2366`,
 *   `UltraWeaponHandler.java:116-130`.
 * - Seam 2: `Entity.java:2424-2432` (`isTargetable()`), `Game.java:1735`.
 */

import { describe, expect, it } from '@jest/globals';

import type {
  IAttackDeclaredPayload,
  IAttackInvalidPayload,
} from '@/types/gameplay/GameSessionAttackEvents';
import type { IAmmoSlotState } from '@/types/gameplay/GameSessionInterfaces';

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
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import type {
  IAIPlayer,
  IAIUnitState,
  IAttackEvent,
  IMovementEvent,
  IPhysicalAttackEvent,
  IRetreatEvent,
} from '../../../ai/IAIPlayer';
import type { IWeapon } from '../../../ai/types';
import type { IViolation } from '../../../invariants/types';

import { SeededRandom } from '../../../core/SeededRandom';
import { InvariantRunner } from '../../../invariants/InvariantRunner';
import { DEFAULT_COMPONENT_DAMAGE } from '../../SimulationRunnerConstants';
import * as weaponAttackC3 from '../weaponAttackC3';
import { getSelectedFiringMode } from '../weaponAttackFiringModes';
import { runAttackPhase } from '../weaponAttackRunner';
import { buildWeaponAttackShotContext } from '../weaponAttackShotContext';
import { validateDeclaredAttackTarget } from '../weaponAttackTargetValidation';

class CountingRandom extends SeededRandom {
  public rollsConsumed = 0;
  private index = 0;

  constructor(private readonly diceSequence: readonly number[] = [6]) {
    super(0);
  }

  override next(): number {
    this.rollsConsumed++;
    const die =
      this.diceSequence[Math.min(this.index, this.diceSequence.length - 1)] ??
      6;
    this.index++;
    return (die - 0.5) / 6;
  }
}

class ScriptedCaptureAI implements IAIPlayer {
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
    facing: side === GameSide.Player ? Facing.Northeast : Facing.Southwest,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    heatSinks: 10,
    heatSinkType: 'single',
    armor: {
      head: 9,
      center_torso: 30,
      center_torso_rear: 10,
      left_torso: 20,
      left_torso_rear: 8,
      right_torso: 20,
      right_torso_rear: 8,
      left_arm: 16,
      right_arm: 16,
      left_leg: 20,
      right_leg: 20,
    },
    structure: {
      head: 3,
      center_torso: 20,
      left_torso: 14,
      right_torso: 14,
      left_arm: 10,
      right_arm: 10,
      left_leg: 14,
      right_leg: 14,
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

function makeState(units: readonly IUnitGameState[]): IGameState {
  return {
    turn: 1,
    phase: GamePhase.WeaponAttack,
    status: GameStatus.Active,
    gameId: 'runner-live',
    activationIndex: 0,
    turnEvents: [],
    units: Object.fromEntries(units.map((unit) => [unit.id, unit])),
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

function makeAC20(id: string, overrides: Partial<IWeapon> = {}): IWeapon {
  return {
    id,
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
    ...overrides,
  };
}

function makeAmmoBin(
  weaponType: string,
  remainingRounds: number,
  binId = `${weaponType}-bin-1`,
): Record<string, IAmmoSlotState> {
  return {
    [binId]: {
      binId,
      weaponType,
      remainingRounds,
      maxRounds: Math.max(remainingRounds, 10),
      location: 'right_torso',
      isExplosive: true,
    },
  };
}

function makeGridWithBlocker(blockerHex: { q: number; r: number }): IHexGrid {
  const radius = 6;
  const hexes = new Map<string, IHex>();
  for (let q = -radius; q <= radius; q++) {
    for (let r = -radius; r <= radius; r++) {
      if (Math.abs(q + r) <= radius) {
        const isBlocker = q === blockerHex.q && r === blockerHex.r;
        hexes.set(`${q},${r}`, {
          coord: { q, r },
          occupantId: null,
          terrain: 'clear',
          elevation: isBlocker ? 3 : 0,
        });
      }
    }
  }
  return { config: { radius }, hexes };
}

describe('Seam 1: buildWeaponAttackShotContext rejects blocked LOS before Sandblaster dice', () => {
  it('consumes zero RNG when direct LOS is blocked for a Sandblaster rate-of-fire autocannon', () => {
    const uac5 = makeUltraAC5('uac-5-0');
    const selectedMode = getSelectedFiringMode(uac5, 'double');
    const grid = makeGridWithBlocker({ q: 2, r: 0 });
    const attacker = makeUnit(
      'player-1',
      GameSide.Player,
      { q: 0, r: 0 },
      {
        facing: Facing.Northeast,
        abilities: ['sandblaster'],
        designatedWeaponType: 'Ultra AC/5',
        ammoState: makeAmmoBin('uac-5', 10),
      },
    );
    const target = makeUnit('opponent-1', GameSide.Opponent, { q: 4, r: 0 });
    const state = makeState([attacker, target]);
    const events: IGameEvent[] = [];
    let diceRolled = 0;

    const shotContext = buildWeaponAttackShotContext({
      currentState: state,
      events,
      gameId: 'seam-1-los',
      unitId: attacker.id,
      weaponId: uac5.id,
      d6Roller: () => {
        diceRolled++;
        return 6;
      },
      grid,
      attackEvent: {
        type: GameEventType.AttackDeclared,
        payload: {
          attackerId: attacker.id,
          targetId: target.id,
          weapons: [uac5.id],
          weaponModes: { [uac5.id]: 'double' },
        },
      },
      attackerNow: attacker,
      targetNow: target,
      targetId: target.id,
      baseWeapon: uac5,
      selectedMode,
      ammoWeaponType: 'uac-5',
    });

    expect(shotContext).toBeUndefined();
    expect(diceRolled).toBe(0);
    expect(events).toHaveLength(1);
    expect(events[0].type).toBe(GameEventType.AttackInvalid);
    expect(events[0].payload).toMatchObject({
      attackerId: attacker.id,
      targetId: target.id,
      weaponId: uac5.id,
      reason: 'NoLineOfSight',
    });
  });

  it('consumes zero RNG in buildWeaponAttackShotContext when weapon is jammed on clear LOS, and rolls 2d6 on a legal clear shot', () => {
    const uac5 = makeUltraAC5('uac-5-0');
    const selectedMode = getSelectedFiringMode(uac5, 'double');
    const grid = makeGridWithBlocker({ q: 0, r: 4 });
    const target = makeUnit('opponent-1', GameSide.Opponent, { q: 3, r: 0 });

    const jammedAttacker = makeUnit(
      'player-1',
      GameSide.Player,
      { q: 0, r: 0 },
      {
        facing: Facing.Northeast,
        abilities: ['sandblaster'],
        designatedWeaponType: 'Ultra AC/5',
        jammedWeapons: [uac5.id],
        ammoState: makeAmmoBin('uac-5', 10),
      },
    );
    const jammedEvents: IGameEvent[] = [];
    let jammedRolls = 0;

    const jammedContext = buildWeaponAttackShotContext({
      currentState: makeState([jammedAttacker, target]),
      events: jammedEvents,
      gameId: 'seam-1-jammed',
      unitId: jammedAttacker.id,
      weaponId: uac5.id,
      d6Roller: () => {
        jammedRolls++;
        return 6;
      },
      grid,
      attackEvent: {
        type: GameEventType.AttackDeclared,
        payload: {
          attackerId: jammedAttacker.id,
          targetId: target.id,
          weapons: [uac5.id],
          weaponModes: { [uac5.id]: 'double' },
        },
      },
      attackerNow: jammedAttacker,
      targetNow: target,
      targetId: target.id,
      baseWeapon: uac5,
      selectedMode,
      ammoWeaponType: 'uac-5',
    });

    expect(jammedContext).toBeUndefined();
    expect(jammedRolls).toBe(0);
    expect(jammedEvents[0].payload).toMatchObject({
      reason: 'WeaponJammed',
    });

    const clearAttacker = makeUnit(
      'player-1',
      GameSide.Player,
      { q: 0, r: 0 },
      {
        facing: Facing.Northeast,
        abilities: ['sandblaster'],
        designatedWeaponType: 'Ultra AC/5',
        ammoState: makeAmmoBin('uac-5', 10),
      },
    );
    const clearEvents: IGameEvent[] = [];
    let clearRolls = 0;

    const clearContext = buildWeaponAttackShotContext({
      currentState: makeState([clearAttacker, target]),
      events: clearEvents,
      gameId: 'seam-1-clear',
      unitId: clearAttacker.id,
      weaponId: uac5.id,
      d6Roller: () => {
        clearRolls++;
        return 6;
      },
      grid,
      attackEvent: {
        type: GameEventType.AttackDeclared,
        payload: {
          attackerId: clearAttacker.id,
          targetId: target.id,
          weapons: [uac5.id],
          weaponModes: { [uac5.id]: 'double' },
        },
      },
      attackerNow: clearAttacker,
      targetNow: target,
      targetId: target.id,
      baseWeapon: uac5,
      selectedMode,
      ammoWeaponType: 'uac-5',
    });

    expect(clearContext).toBeDefined();
    expect(clearRolls).toBe(2);
    expect(clearContext?.selectedShotWeapons).toHaveLength(2);
    expect(clearEvents).toHaveLength(0);
  });

  it('consumes zero RNG for a blocked Sandblaster shot in runAttackPhase while allowing a legal sibling weapon to fire cleanly', () => {
    const uac5 = makeUltraAC5('uac-5-0');
    const laser = makeMediumLaser('ml-1');
    const grid = makeGridWithBlocker({ q: 2, r: 0 });

    const attacker = makeUnit(
      'player-1',
      GameSide.Player,
      { q: 0, r: 0 },
      {
        facing: Facing.Northeast,
        abilities: ['sandblaster'],
        designatedWeaponType: 'Ultra AC/5',
        ammoState: makeAmmoBin('uac-5', 10),
      },
    );
    const blockedEnemy = makeUnit('opponent-blocked', GameSide.Opponent, {
      q: 4,
      r: 0,
    });
    const clearEnemy = makeUnit('opponent-clear', GameSide.Opponent, {
      q: 1,
      r: -1,
    });

    const blockedOnlyRandom = new CountingRandom([6]);
    const blockedOnlyEvents: IGameEvent[] = [];
    const blockedOnlyViolations: IViolation[] = [];
    const blockedOnlyResult = runAttackPhase({
      state: makeState([attacker, blockedEnemy]),
      botPlayer: new ScriptedCaptureAI({
        'player-1': {
          targetId: blockedEnemy.id,
          weapons: [uac5.id],
          weaponModes: { [uac5.id]: 'double' },
        },
      }),
      grid,
      invariantRunner: new InvariantRunner(),
      violations: blockedOnlyViolations,
      events: blockedOnlyEvents,
      gameId: 'seam-1-runner-blocked-only',
      random: blockedOnlyRandom,
      weaponsByUnit: new Map([[attacker.id, [uac5]]]),
    });

    expect(blockedOnlyRandom.rollsConsumed).toBe(0);
    expect(blockedOnlyEvents.map((e) => e.type)).toEqual([
      GameEventType.AttackInvalid,
    ]);
    expect(blockedOnlyEvents[0].payload).toMatchObject({
      attackerId: attacker.id,
      targetId: blockedEnemy.id,
      weaponId: uac5.id,
      reason: 'NoLineOfSight',
    });
    expect(blockedOnlyResult.units[attacker.id].heat).toBe(0);
    expect(
      blockedOnlyResult.units[attacker.id].ammoState?.['uac-5-bin-1']
        ?.remainingRounds,
    ).toBe(10);

    const siblingOnlyRandom = new CountingRandom([6]);
    const siblingOnlyEvents: IGameEvent[] = [];
    runAttackPhase({
      state: makeState([attacker, clearEnemy]),
      botPlayer: new ScriptedCaptureAI({
        'player-1': {
          targetId: clearEnemy.id,
          weapons: [laser.id],
        },
      }),
      grid,
      invariantRunner: new InvariantRunner(),
      violations: [],
      events: siblingOnlyEvents,
      gameId: 'seam-1-sibling-baseline',
      random: siblingOnlyRandom,
      weaponsByUnit: new Map([[attacker.id, [uac5, laser]]]),
    });

    const combinedRandom = new CountingRandom([6]);
    const combinedEvents: IGameEvent[] = [];
    const combinedResult = runAttackPhase({
      state: makeState([attacker, blockedEnemy, clearEnemy]),
      botPlayer: new ScriptedCaptureAI({
        'player-1': {
          targetId: blockedEnemy.id,
          weapons: [uac5.id, laser.id],
          weaponTargets: {
            [uac5.id]: blockedEnemy.id,
            [laser.id]: clearEnemy.id,
          },
          weaponModes: { [uac5.id]: 'double' },
        },
      }),
      grid,
      invariantRunner: new InvariantRunner(),
      violations: [],
      events: combinedEvents,
      gameId: 'seam-1-runner-combined',
      random: combinedRandom,
      weaponsByUnit: new Map([[attacker.id, [uac5, laser]]]),
    });

    expect(combinedRandom.rollsConsumed).toBe(siblingOnlyRandom.rollsConsumed);
    expect(
      combinedEvents.filter((e) => e.type === GameEventType.AttackInvalid),
    ).toEqual([
      expect.objectContaining({
        payload: expect.objectContaining({
          weaponId: uac5.id,
          targetId: blockedEnemy.id,
          reason: 'NoLineOfSight',
        }),
      }),
    ]);
    expect(
      combinedEvents.filter((e) => e.type === GameEventType.AttackDeclared),
    ).toEqual([
      expect.objectContaining({
        payload: expect.objectContaining({
          targetId: clearEnemy.id,
          weapons: [laser.id],
        }),
      }),
    ]);
    expect(
      combinedResult.units[attacker.id].ammoState?.['uac-5-bin-1']
        ?.remainingRounds,
    ).toBe(10);
    expect(combinedResult.units[attacker.id].weaponsFiredThisTurn).toEqual([
      laser.id,
    ]);
  });
});

describe('Seam 2: target operability delegation, disabled/withdrawn/invalid targets, and legal sibling', () => {
  it('keeps disabled and withdrawing-on-field targets legal while rejecting off-field and invalid targets with preserved precedence', () => {
    const attacker = makeUnit('player-1', GameSide.Player, { q: 0, r: 0 });
    const legalCases: readonly {
      readonly label: string;
      readonly target: IUnitGameState;
    }[] = [
      {
        label: 'shutdown target',
        target: makeUnit(
          'o-shutdown',
          GameSide.Opponent,
          { q: 2, r: 0 },
          {
            shutdown: true,
          },
        ),
      },
      {
        label: 'unconscious-pilot target',
        target: makeUnit(
          'o-ko',
          GameSide.Opponent,
          { q: 2, r: 0 },
          {
            pilotConscious: false,
          },
        ),
      },
      {
        label: 'withdrawing-on-field target',
        target: makeUnit(
          'o-withdrawing',
          GameSide.Opponent,
          { q: 2, r: 0 },
          {
            isWithdrawing: true,
            isRetreating: true,
            hasRetreated: false,
          },
        ),
      },
    ];

    for (const testCase of legalCases) {
      const events: IGameEvent[] = [];
      const result = validateDeclaredAttackTarget({
        currentState: makeState([attacker, testCase.target]),
        events,
        gameId: `seam-2-legal-${testCase.label}`,
        unitId: attacker.id,
        targetId: testCase.target.id,
        declaredWeaponIds: ['ml-1'],
      });
      expect(result.permitted).toBe(true);
      expect(events).toHaveLength(0);
    }

    const invalidCases: readonly {
      readonly label: string;
      readonly targetId: string;
      readonly target?: IUnitGameState;
      readonly expectedDetails: string;
    }[] = [
      {
        label: 'missing target',
        targetId: 'missing-id',
        expectedDetails: "Target 'missing-id' does not exist",
      },
      {
        label: 'destroyed target',
        targetId: 'o-dead',
        target: makeUnit(
          'o-dead',
          GameSide.Opponent,
          { q: 2, r: 0 },
          {
            destroyed: true,
          },
        ),
        expectedDetails: "Target 'o-dead' is destroyed",
      },
      {
        label: 'destroyed + ejected preserves destroyed precedence',
        targetId: 'o-dead-ejected',
        target: makeUnit(
          'o-dead-ejected',
          GameSide.Opponent,
          { q: 2, r: 0 },
          {
            destroyed: true,
            hasEjected: true,
          },
        ),
        expectedDetails: "Target 'o-dead-ejected' is destroyed",
      },
      {
        label: 'destroyed + retreated preserves destroyed precedence',
        targetId: 'o-dead-retreated',
        target: makeUnit(
          'o-dead-retreated',
          GameSide.Opponent,
          { q: 2, r: 0 },
          {
            destroyed: true,
            hasRetreated: true,
          },
        ),
        expectedDetails: "Target 'o-dead-retreated' is destroyed",
      },
      {
        label: 'withdrawn off-board (hasRetreated)',
        targetId: 'o-retreated',
        target: makeUnit(
          'o-retreated',
          GameSide.Opponent,
          { q: 2, r: 0 },
          {
            hasRetreated: true,
          },
        ),
        expectedDetails: "Target 'o-retreated' has retreated",
      },
      {
        label: 'ejected target',
        targetId: 'o-ejected',
        target: makeUnit(
          'o-ejected',
          GameSide.Opponent,
          { q: 2, r: 0 },
          {
            hasEjected: true,
          },
        ),
        expectedDetails: "Target 'o-ejected' has ejected",
      },
      {
        label: 'same-side target',
        targetId: 'ally-1',
        target: makeUnit('ally-1', GameSide.Player, { q: 2, r: 0 }),
        expectedDetails: "Target 'ally-1' is on the same side as attacker",
      },
    ];

    for (const testCase of invalidCases) {
      const units = testCase.target ? [attacker, testCase.target] : [attacker];
      const events: IGameEvent[] = [];
      const result = validateDeclaredAttackTarget({
        currentState: makeState(units),
        events,
        gameId: `seam-2-invalid-${testCase.label}`,
        unitId: attacker.id,
        targetId: testCase.targetId,
        declaredWeaponIds: ['ml-1'],
      });
      expect(result.permitted).toBe(false);
      expect(events).toHaveLength(1);
      expect(events[0].payload).toMatchObject({
        attackerId: attacker.id,
        targetId: testCase.targetId,
        weaponId: 'ml-1',
        reason: 'InvalidTarget',
        details: testCase.expectedDetails,
      } satisfies Partial<IAttackInvalidPayload>);
    }
  });

  it('fires on disabled/withdrawing targets and rejects withdrawn/invalid targets while letting a legal sibling resolve without secondary penalty', () => {
    const ml0 = makeMediumLaser('ml-0');
    const ml1 = makeMediumLaser('ml-1');
    const attacker = makeUnit(
      'player-1',
      GameSide.Player,
      { q: 0, r: 0 },
      {
        facing: Facing.Northeast,
      },
    );
    const disabledTarget = makeUnit(
      'opponent-disabled',
      GameSide.Opponent,
      { q: 2, r: 0 },
      { shutdown: true, pilotConscious: false, isWithdrawing: true },
    );

    const disabledEvents: IGameEvent[] = [];
    runAttackPhase({
      state: makeState([attacker, disabledTarget]),
      botPlayer: new ScriptedCaptureAI({
        'player-1': {
          targetId: disabledTarget.id,
          weapons: [ml0.id],
        },
      }),
      invariantRunner: new InvariantRunner(),
      violations: [],
      events: disabledEvents,
      gameId: 'seam-2-disabled-fires',
      random: new CountingRandom([6]),
      weaponsByUnit: new Map([[attacker.id, [ml0]]]),
    });

    expect(
      disabledEvents.some((e) => e.type === GameEventType.AttackInvalid),
    ).toBe(false);
    expect(
      disabledEvents.some((e) => e.type === GameEventType.AttackDeclared),
    ).toBe(true);
    expect(
      disabledEvents.some((e) => e.type === GameEventType.AttackResolved),
    ).toBe(true);

    const withdrawnTarget = makeUnit(
      'opponent-withdrawn',
      GameSide.Opponent,
      { q: 2, r: 0 },
      { hasRetreated: true },
    );
    const legalSiblingTarget = makeUnit('opponent-legal', GameSide.Opponent, {
      q: 2,
      r: -1,
    });
    const splitEvents: IGameEvent[] = [];
    const splitResult = runAttackPhase({
      state: makeState([attacker, withdrawnTarget, legalSiblingTarget]),
      botPlayer: new ScriptedCaptureAI({
        'player-1': {
          targetId: withdrawnTarget.id,
          weapons: [ml0.id, ml1.id],
          weaponTargets: {
            [ml0.id]: withdrawnTarget.id,
            [ml1.id]: legalSiblingTarget.id,
          },
        },
      }),
      invariantRunner: new InvariantRunner(),
      violations: [],
      events: splitEvents,
      gameId: 'seam-2-withdrawn-plus-sibling',
      random: new CountingRandom([6]),
      weaponsByUnit: new Map([[attacker.id, [ml0, ml1]]]),
    });

    const invalidEvents = splitEvents.filter(
      (e) => e.type === GameEventType.AttackInvalid,
    );
    expect(invalidEvents).toHaveLength(1);
    expect(invalidEvents[0].payload).toMatchObject({
      attackerId: attacker.id,
      targetId: withdrawnTarget.id,
      weaponId: ml0.id,
      reason: 'InvalidTarget',
      details: "Target 'opponent-withdrawn' has retreated",
    });

    const declaredEvents = splitEvents.filter(
      (e) => e.type === GameEventType.AttackDeclared,
    );
    expect(declaredEvents).toHaveLength(1);
    const declaredPayload = declaredEvents[0].payload as IAttackDeclaredPayload;
    expect(declaredPayload.targetId).toBe(legalSiblingTarget.id);
    expect(declaredPayload.weapons).toEqual([ml1.id]);
    expect(
      declaredPayload.modifiers.some((m) =>
        m.name.toLowerCase().includes('secondary'),
      ),
    ).toBe(false);
    expect(splitResult.units[attacker.id].weaponsFiredThisTurn).toEqual([
      ml1.id,
    ]);
  });
});

describe('Seam 5: weaponAttackC3 obsolete scalar helper stays removed with compatibility exports intact', () => {
  it('omits removed isTargetInAttackerFrontArc while keeping C3 and missile guidance exports', () => {
    expect('isTargetInAttackerFrontArc' in weaponAttackC3).toBe(false);
    expect(typeof weaponAttackC3.hasPlaytest3C3SpotterLineOfSightRule).toBe(
      'function',
    );
    expect(typeof weaponAttackC3.hydrateC3StateForAttack).toBe('function');
    expect(typeof weaponAttackC3.iNarcHomingToHitModifier).toBe('function');
    expect(typeof weaponAttackC3.iNarcHaywireToHitModifier).toBe('function');
    expect(typeof weaponAttackC3.isAttackerStealthArmorActive).toBe('function');
    expect(typeof weaponAttackC3.isFlightPathAffectedByINarcECM).toBe(
      'function',
    );
  });
});

describe('Seam 6: runAttackPhase refreshes live ally/enemy AI snapshots before each action', () => {
  it('gives subsequent allies and opponents live post-action snapshots instead of pre-phase snapshots', () => {
    const uac5 = makeUltraAC5('uac-5-0');
    const ac20 = makeAC20('ac-20-0');
    const enemyLaser = makeMediumLaser('enemy-ml-0', { location: 'left_arm' });

    const player1 = makeUnit(
      'player-1',
      GameSide.Player,
      { q: 0, r: 0 },
      {
        facing: Facing.Northeast,
        heat: 0,
        ammoState: {
          ...makeAmmoBin('uac-5', 10, 'p1-uac5-bin'),
          ...makeAmmoBin('ac-20', 5, 'p1-ac20-bin'),
        },
      },
    );
    const player2 = makeUnit(
      'player-2',
      GameSide.Player,
      { q: 0, r: 1 },
      {
        facing: Facing.Northeast,
      },
    );
    // Low armor/structure on non-CT locations so a 20-dmg AC/20 hit blows off a
    // location (or knocks opponent-1 prone) without destroying the unit outright.
    const opponent1 = makeUnit(
      'opponent-1',
      GameSide.Opponent,
      { q: 2, r: 0 },
      {
        facing: Facing.Southwest,
        armor: {
          head: 9,
          center_torso: 40,
          center_torso_rear: 10,
          left_torso: 1,
          left_torso_rear: 1,
          right_torso: 1,
          right_torso_rear: 1,
          left_arm: 1,
          right_arm: 1,
          left_leg: 1,
          right_leg: 1,
        },
        structure: {
          head: 3,
          center_torso: 30,
          left_torso: 1,
          right_torso: 1,
          left_arm: 1,
          right_arm: 1,
          left_leg: 1,
          right_leg: 1,
        },
      },
    );
    const opponent2 = makeUnit(
      'opponent-2',
      GameSide.Opponent,
      { q: 3, r: 1 },
      { facing: Facing.Southwest },
    );

    const bot = new ScriptedCaptureAI({
      // player-1 fires UAC/5 in double mode first (rolls natural 2 -> jams!)
      // and then AC/20 (rolls 6+6 -> hits right_arm/location with 20 dmg,
      // adding heat and spending ammo).
      'player-1': {
        targetId: opponent1.id,
        weapons: [uac5.id, ac20.id],
        weaponModes: { [uac5.id]: 'double' },
      },
    });

    // Dice sequence:
    // - uac-5 double shot 1 attack roll: 1, 1 (natural 2 -> miss + jam!)
    // - ac-20 attack roll: 6, 6 (hit!)
    // - ac-20 hit location roll: 5, 5 (10 -> right_arm on front table!)
    // - remaining rolls (e.g. PSR / crits): 1, 1 (fail 20-damage PSR -> prone!)
    const random = new CountingRandom([1, 1, 6, 6, 5, 5, 1, 1, 1, 1]);
    const events: IGameEvent[] = [];
    const finalState = runAttackPhase({
      state: makeState([player1, player2, opponent1, opponent2]),
      botPlayer: bot,
      invariantRunner: new InvariantRunner(),
      violations: [],
      events,
      gameId: 'seam-6-live-snapshots',
      random,
      weaponsByUnit: new Map<string, readonly IWeapon[]>([
        [player1.id, [uac5, ac20]],
        [player2.id, [makeMediumLaser('p2-ml-0')]],
        [opponent1.id, [enemyLaser]],
        [opponent2.id, [makeMediumLaser('o2-ml-0')]],
      ]),
    });

    // Sanity check that player-1's actions actually mutated live state mid-phase.
    expect(finalState.units[player1.id].weaponsFiredThisTurn).toEqual(
      expect.arrayContaining([uac5.id, ac20.id]),
    );
    expect(finalState.units[player1.id].jammedWeapons).toContain(uac5.id);
    expect(finalState.units[opponent1.id].destroyedLocations).toContain(
      'left_arm',
    );
    expect(finalState.units[opponent1.id].destroyed).toBe(false);

    // When player-2 (ally of player-1) acts, it must see opponent-1's LIVE
    // post-hit destroyedLocations and destroyed left_arm weapon (NOT stale pre-phase).
    const enemiesSeenByPlayer2 = bot.observedEnemiesByAttacker.get(player2.id);
    expect(enemiesSeenByPlayer2).toBeDefined();
    const opp1SeenByPlayer2 = enemiesSeenByPlayer2?.find(
      (enemy) => enemy.unitId === opponent1.id,
    );
    expect(opp1SeenByPlayer2).toBeDefined();
    expect(opp1SeenByPlayer2?.destroyedLocations).toContain('left_arm');
    expect(
      opp1SeenByPlayer2?.weapons.find((w) => w.id === enemyLaser.id)?.destroyed,
    ).toBe(true);

    // When opponent-2 acts later in the same phase, it must see player-1's LIVE
    // post-fire decremented ammo and jammed UAC/5 (NOT pre-phase full ammo/unjammed).
    const enemiesSeenByOpponent2 = bot.observedEnemiesByAttacker.get(
      opponent2.id,
    );
    expect(enemiesSeenByOpponent2).toBeDefined();
    const p1SeenByOpponent2 = enemiesSeenByOpponent2?.find(
      (enemy) => enemy.unitId === player1.id,
    );
    expect(p1SeenByOpponent2).toBeDefined();
    expect(
      p1SeenByOpponent2?.weapons.find((w) => w.id === uac5.id)?.destroyed,
    ).toBe(true);
    expect(p1SeenByOpponent2?.ammo[ac20.id]).toBe(4);
    expect(p1SeenByOpponent2?.ammo[uac5.id]).toBeLessThan(10);
  });
});
