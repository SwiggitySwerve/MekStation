/**
 * Focused tests for SimulationRunner manifest-less sibling weapon legality
 * roster forwarding (Phase 2 follow-up to CJ-2 / Seam 4).
 *
 * Pinned MegaMek citations (`config/reference-policy/derivation.json`
 * `goalPins.megamek` = `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `megamek/src/megamek/server/totalWarfare/TWGameManager.java:20885-20906`:
 *   a critical hit damages only `cs.getMount()`, never healthy sibling mounts
 *   sharing a display name.
 * - `megamek/src/megamek/common/equipment/Mounted.java:763-771`:
 *   `isReady` checks `!destroyed && !missing && !jammed` per mount.
 * - `megamek/src/megamek/common/actions/compute/ComputeToHitIsImpossible.java:1983-1992`:
 *   per-mount jammed (`WeaponJammed`) and not-ready (`WeaponNotReady`) checks.
 */

import { describe, expect, it } from '@jest/globals';

import type {
  IAttackDeclaredPayload,
  IAttackInvalidPayload,
  IAttackResolvedPayload,
} from '@/types/gameplay/GameSessionAttackEvents';
import type { IAmmoSlotState } from '@/types/gameplay/GameSessionInterfaces';
import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution/types';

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
} from '../../ai/IAIPlayer';
import type { IWeapon } from '../../ai/types';
import type { IViolation } from '../../invariants/types';

import { SeededRandom } from '../../core/SeededRandom';
import { InvariantRunner } from '../../invariants/InvariantRunner';
import { runAttackPhase } from '../phases/weaponAttack';
import { buildWeaponLookup } from '../phases/weaponAttackContext';
import { createWeaponAttackManifestResolver } from '../phases/weaponAttackManifest';
import { declareWeaponAttackMount } from '../phases/weaponAttackMount';
import {
  evaluateRunnerMountPreShotLegality,
  legalDeclaredTargetIdsForPrimarySelection,
} from '../phases/weaponAttackMountLegality';
import { DEFAULT_COMPONENT_DAMAGE } from '../SimulationRunnerConstants';
import { toAIUnitState } from '../SimulationRunnerSupport';

class CountingRandom extends SeededRandom {
  public rollsConsumed = 0;

  constructor(private readonly fixedDie = 4) {
    super(0);
  }

  override next(): number {
    this.rollsConsumed++;
    return (this.fixedDie - 0.5) / 6;
  }
}

class ScriptedPayloadAI implements IAIPlayer {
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

  playAttackPhase(attacker: IAIUnitState): IAttackEvent | null {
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
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {
      head: 9,
      center_torso: 31,
      center_torso_rear: 10,
      left_torso: 22,
      left_torso_rear: 8,
      right_torso: 22,
      right_torso_rear: 8,
      left_arm: 17,
      right_arm: 17,
      left_leg: 21,
      right_leg: 21,
    },
    structure: {
      head: 3,
      center_torso: 21,
      left_torso: 14,
      right_torso: 14,
      left_arm: 11,
      right_arm: 11,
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

function makeSrm2(id: string, overrides: Partial<IWeapon> = {}): IWeapon {
  return {
    id,
    name: 'SRM 2',
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
    damage: 4,
    heat: 2,
    minRange: 0,
    ammoPerTon: 50,
    ammoWeaponType: 'srm-2',
    destroyed: false,
    location: 'right_torso',
    mountingArc: FiringArc.Front,
    ...overrides,
  };
}

function makeState(
  units: Readonly<Record<string, IUnitGameState>>,
  turn = 1,
): IGameState {
  return {
    gameId: 'runner-roster-legality-test',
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
  readonly fixedDie?: number;
}) {
  const random = new CountingRandom(options.fixedDie ?? 4);
  const botPlayer = new ScriptedPayloadAI(options.plans);
  const events: IGameEvent[] = [];
  const violations: IViolation[] = [];

  const result = runAttackPhase({
    state: options.state,
    botPlayer,
    invariantRunner: new InvariantRunner(),
    violations,
    events,
    gameId: options.state.gameId,
    random,
    weaponsByUnit: options.weaponsByUnit,
  });

  return { result, events, random, violations };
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

describe('SimulationRunner manifest-less sibling legality roster forwarding', () => {
  it('evaluateRunnerMountPreShotLegality preserves surviving sibling when given full stable weaponRoster and keeps manifest fallback when omitted or empty', () => {
    const ml0 = makeMediumLaser('medium-laser-0', {
      location: 'center_torso',
    });
    const ml1 = makeMediumLaser('medium-laser-1', {
      location: 'center_torso',
    });
    const attacker = makeUnit(
      'p1',
      GameSide.Player,
      { q: 0, r: 0 },
      {
        componentDamage: {
          ...DEFAULT_COMPONENT_DAMAGE,
          weaponsDestroyed: ['Medium Laser'],
        },
      },
    );
    const target = makeUnit('e1', GameSide.Opponent, { q: 0, r: -2 });
    const state = makeState({ p1: attacker, e1: target });

    const roster = [ml0, ml1];
    const firstResult = evaluateRunnerMountPreShotLegality({
      currentState: state,
      events: [],
      unitId: 'p1',
      weaponId: ml0.id,
      attackerNow: attacker,
      targetNow: target,
      baseWeapon: ml0,
      weaponRoster: roster,
    });
    expect(firstResult).toEqual(
      expect.objectContaining({
        legal: false,
        reason: 'WeaponDestroyed',
      }),
    );

    const siblingResult = evaluateRunnerMountPreShotLegality({
      currentState: state,
      events: [],
      unitId: 'p1',
      weaponId: ml1.id,
      attackerNow: attacker,
      targetNow: target,
      baseWeapon: ml1,
      weaponRoster: roster,
    });
    expect(siblingResult).toEqual({ legal: true });

    // When criticalSlotManifest is present (both intact slots + 1 legacy
    // name-only entry) and weaponRoster is omitted or empty, manifest fallback
    // must derive the 2-mount roster rather than shadowing it with [].
    const manifest: CriticalSlotManifest = {
      center_torso: [
        {
          slotIndex: 10,
          componentType: 'weapon',
          componentName: 'Medium Laser',
          weaponId: 'medium-laser-0',
          destroyed: false,
        },
        {
          slotIndex: 11,
          componentType: 'weapon',
          componentName: 'Medium Laser',
          weaponId: 'medium-laser-1',
          destroyed: false,
        },
      ],
    };
    const manifestAttacker: IUnitGameState = {
      ...attacker,
      criticalSlotManifest: manifest,
    };
    const manifestState = makeState({ p1: manifestAttacker, e1: target });

    expect(
      evaluateRunnerMountPreShotLegality({
        currentState: manifestState,
        events: [],
        unitId: 'p1',
        weaponId: ml0.id,
        attackerNow: manifestAttacker,
        targetNow: target,
        baseWeapon: ml0,
      }),
    ).toEqual(
      expect.objectContaining({
        legal: false,
        reason: 'WeaponDestroyed',
      }),
    );
    expect(
      evaluateRunnerMountPreShotLegality({
        currentState: manifestState,
        events: [],
        unitId: 'p1',
        weaponId: ml1.id,
        attackerNow: manifestAttacker,
        targetNow: target,
        baseWeapon: ml1,
      }),
    ).toEqual({ legal: true });
    expect(
      evaluateRunnerMountPreShotLegality({
        currentState: manifestState,
        events: [],
        unitId: 'p1',
        weaponId: ml1.id,
        attackerNow: manifestAttacker,
        targetNow: target,
        baseWeapon: ml1,
        weaponRoster: [],
      }),
    ).toEqual({ legal: true });
  });

  it('runAttackPhase destroys only one identical sibling on one legacy weaponsDestroyed name and fires the intact sibling', () => {
    const ml0 = makeMediumLaser('medium-laser-0', {
      location: 'center_torso',
    });
    const ml1 = makeMediumLaser('medium-laser-1', {
      location: 'center_torso',
    });
    const attacker = makeUnit(
      'p1',
      GameSide.Player,
      { q: 0, r: 0 },
      {
        componentDamage: {
          ...DEFAULT_COMPONENT_DAMAGE,
          weaponsDestroyed: ['Medium Laser'],
        },
      },
    );
    const target = makeUnit('e1', GameSide.Opponent, { q: 0, r: -2 });

    // AI snapshot and runner execution must agree 1:1.
    const aiSnapshot = toAIUnitState(attacker, [ml0, ml1]);
    expect(
      aiSnapshot.weapons.map((w) => ({ id: w.id, destroyed: w.destroyed })),
    ).toEqual([
      { id: 'medium-laser-0', destroyed: true },
      { id: 'medium-laser-1', destroyed: false },
    ]);

    const { events, result } = runScenario({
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
    expect(result.units['p1'].weaponsFiredThisTurn).toEqual(['medium-laser-1']);
  });

  it('runAttackPhase keeps surviving sibling legal when declared alone or in reversed declaration order', () => {
    const ml0 = makeMediumLaser('medium-laser-0', {
      location: 'center_torso',
    });
    const ml1 = makeMediumLaser('medium-laser-1', {
      location: 'center_torso',
    });
    const attacker = makeUnit(
      'p1',
      GameSide.Player,
      { q: 0, r: 0 },
      {
        componentDamage: {
          ...DEFAULT_COMPONENT_DAMAGE,
          weaponsDestroyed: ['Medium Laser'],
        },
      },
    );
    const target = makeUnit('e1', GameSide.Opponent, { q: 0, r: -2 });

    // Declaring ONLY the surviving sibling (exact AI declaration after toAIUnitState).
    const survivingOnly = runScenario({
      state: makeState({ p1: attacker, e1: target }),
      weaponsByUnit: new Map([
        ['p1', [ml0, ml1]],
        ['e1', []],
      ]),
      plans: {
        p1: {
          targetId: 'e1',
          weapons: ['medium-laser-1'],
        },
      },
    });
    expect(invalidPayloads(survivingOnly.events)).toEqual([]);
    expect(
      declaredPayloads(survivingOnly.events).map((p) => p.weapons),
    ).toEqual([['medium-laser-1']]);
    expect(survivingOnly.result.units['p1'].weaponsFiredThisTurn).toEqual([
      'medium-laser-1',
    ]);

    // Declaring in reverse order still budgets against the stable unit roster [ml0, ml1].
    const reversed = runScenario({
      state: makeState({ p1: attacker, e1: target }),
      weaponsByUnit: new Map([
        ['p1', [ml0, ml1]],
        ['e1', []],
      ]),
      plans: {
        p1: {
          targetId: 'e1',
          weapons: ['medium-laser-1', 'medium-laser-0'],
        },
      },
    });
    expect(invalidPayloads(reversed.events)).toEqual([
      expect.objectContaining({
        weaponId: 'medium-laser-0',
        reason: 'WeaponDestroyed',
      }),
    ]);
    expect(declaredPayloads(reversed.events).map((p) => p.weapons)).toEqual([
      ['medium-laser-1'],
    ]);
    expect(reversed.result.units['p1'].weaponsFiredThisTurn).toEqual([
      'medium-laser-1',
    ]);
  });

  it('budgets legacy destroyedEquipment entries and destroys both siblings when two legacy names are recorded', () => {
    const ml0 = makeMediumLaser('medium-laser-0', {
      location: 'center_torso',
    });
    const ml1 = makeMediumLaser('medium-laser-1', {
      location: 'center_torso',
    });
    const target = makeUnit('e1', GameSide.Opponent, { q: 0, r: -2 });

    // Single legacy name in destroyedEquipment disables only ml0.
    const equipOneHit = runScenario({
      state: makeState({
        p1: makeUnit(
          'p1',
          GameSide.Player,
          { q: 0, r: 0 },
          { destroyedEquipment: ['Medium Laser'] },
        ),
        e1: target,
      }),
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
    expect(invalidPayloads(equipOneHit.events)).toEqual([
      expect.objectContaining({
        weaponId: 'medium-laser-0',
        reason: 'WeaponDestroyed',
      }),
    ]);
    expect(declaredPayloads(equipOneHit.events).map((p) => p.weapons)).toEqual([
      ['medium-laser-1'],
    ]);

    // Two legacy names disable BOTH siblings with zero shots and zero dice consumed.
    const twoHits = runScenario({
      state: makeState({
        p1: makeUnit(
          'p1',
          GameSide.Player,
          { q: 0, r: 0 },
          {
            componentDamage: {
              ...DEFAULT_COMPONENT_DAMAGE,
              weaponsDestroyed: ['Medium Laser', 'Medium Laser'],
            },
          },
        ),
        e1: target,
      }),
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
    expect(
      invalidPayloads(twoHits.events).map((p) => ({
        weaponId: p.weaponId,
        reason: p.reason,
      })),
    ).toEqual([
      { weaponId: 'medium-laser-0', reason: 'WeaponDestroyed' },
      { weaponId: 'medium-laser-1', reason: 'WeaponDestroyed' },
    ]);
    expect(declaredPayloads(twoHits.events)).toEqual([]);
    expect(twoHits.random.rollsConsumed).toBe(0);
  });

  it('honors destroyed-location and un-IDd name-only manifest-slot priority so first-in-roster intact sibling still fires', () => {
    const mlRa = makeMediumLaser('ml-ra', { location: 'right_arm' });
    const mlLa = makeMediumLaser('ml-la', { location: 'left_arm' });
    const target = makeUnit('e1', GameSide.Opponent, { q: 0, r: -2 });

    // Destroyed left_arm absorbs the 1 legacy 'Medium Laser' entry on ml-la, keeping ml-ra legal!
    const byDestroyedLoc = runScenario({
      state: makeState({
        p1: makeUnit(
          'p1',
          GameSide.Player,
          { q: 0, r: 0 },
          {
            destroyedLocations: ['left_arm'],
            componentDamage: {
              ...DEFAULT_COMPONENT_DAMAGE,
              weaponsDestroyed: ['Medium Laser'],
            },
          },
        ),
        e1: target,
      }),
      weaponsByUnit: new Map([
        ['p1', [mlRa, mlLa]],
        ['e1', []],
      ]),
      plans: {
        p1: {
          targetId: 'e1',
          weapons: ['ml-ra'],
        },
      },
    });
    expect(invalidPayloads(byDestroyedLoc.events)).toEqual([]);
    expect(
      declaredPayloads(byDestroyedLoc.events).map((p) => p.weapons),
    ).toEqual([['ml-ra']]);

    // Un-ID'd destroyed manifest slot in left_arm absorbs the 1 legacy entry on ml-la, keeping ml-ra legal!
    const byNameOnlyManifestSlot = runScenario({
      state: makeState({
        p1: makeUnit(
          'p1',
          GameSide.Player,
          { q: 0, r: 0 },
          {
            componentDamage: {
              ...DEFAULT_COMPONENT_DAMAGE,
              weaponsDestroyed: ['Medium Laser'],
            },
            criticalSlotManifest: {
              left_arm: [
                {
                  slotIndex: 5,
                  componentType: 'weapon',
                  componentName: 'Medium Laser',
                  destroyed: true,
                },
              ],
            },
          },
        ),
        e1: target,
      }),
      weaponsByUnit: new Map([
        ['p1', [mlRa, mlLa]],
        ['e1', []],
      ]),
      plans: {
        p1: {
          targetId: 'e1',
          weapons: ['ml-ra'],
        },
      },
    });
    expect(invalidPayloads(byNameOnlyManifestSlot.events)).toEqual([]);
    expect(
      declaredPayloads(byNameOnlyManifestSlot.events).map((p) => p.weapons),
    ).toEqual([['ml-ra']]);
  });

  it('legalDeclaredTargetIdsForPrimarySelection preserves the surviving sibling target for primary target selection', () => {
    const ml0 = makeMediumLaser('medium-laser-0', {
      location: 'center_torso',
    });
    const ml1 = makeMediumLaser('medium-laser-1', {
      location: 'center_torso',
    });
    const attacker = makeUnit(
      'p1',
      GameSide.Player,
      { q: 0, r: 0 },
      {
        componentDamage: {
          ...DEFAULT_COMPONENT_DAMAGE,
          weaponsDestroyed: ['Medium Laser'],
        },
      },
    );
    const e1 = makeUnit('e1', GameSide.Opponent, { q: 0, r: -2 });
    const e2 = makeUnit('e2', GameSide.Opponent, { q: 1, r: -2 });
    const state = makeState({ p1: attacker, e1, e2 });
    const weaponLookup = buildWeaponLookup(attacker, [ml0, ml1]);
    const attackEvent: IAttackEvent = {
      type: GameEventType.AttackDeclared,
      payload: {
        attackerId: 'p1',
        targetId: 'e1',
        weapons: ['medium-laser-0', 'medium-laser-1'],
        weaponTargets: {
          'medium-laser-0': 'e1',
          'medium-laser-1': 'e2',
        },
      },
    };

    // With hydratedWeapons passed: only e2 (surviving sibling's target) is legal.
    expect(
      legalDeclaredTargetIdsForPrimarySelection({
        currentState: state,
        events: [],
        unitId: 'p1',
        attackEvent,
        hydratedWeapons: [ml0, ml1],
        weaponLookup,
      }),
    ).toEqual(['e2']);

    // Direct caller passing only weaponLookup (hydratedWeapons omitted) also resolves stable roster.
    expect(
      legalDeclaredTargetIdsForPrimarySelection({
        currentState: state,
        events: [],
        unitId: 'p1',
        attackEvent,
        weaponLookup,
      }),
    ).toEqual(['e2']);

    // End-to-end runAttackPhase fires ml1 at e2 as the primary target (no secondary-target penalty).
    const { events } = runScenario({
      state,
      weaponsByUnit: new Map([
        ['p1', [ml0, ml1]],
        ['e1', []],
        ['e2', []],
      ]),
      plans: {
        p1: {
          targetId: 'e1',
          weapons: ['medium-laser-0', 'medium-laser-1'],
          weaponTargets: {
            'medium-laser-0': 'e1',
            'medium-laser-1': 'e2',
          },
        },
      },
    });
    expect(invalidPayloads(events)).toEqual([
      expect.objectContaining({
        targetId: 'e1',
        weaponId: 'medium-laser-0',
        reason: 'WeaponDestroyed',
      }),
    ]);
    const declared = declaredPayloads(events);
    expect(declared).toHaveLength(1);
    expect(declared[0].targetId).toBe('e2');
    expect(declared[0].weapons).toEqual(['medium-laser-1']);
    expect(
      declared[0].modifiers?.some((m) =>
        m.name.toLowerCase().includes('secondary'),
      ),
    ).toBe(false);
  });

  it('preserves existing fatal ordering, duplicate, jammed, ammo, target validation, and weaponsByUnit fallback in declareWeaponAttackMount', () => {
    const ml0 = makeMediumLaser('medium-laser-0', {
      location: 'center_torso',
    });
    const ml1 = makeMediumLaser('medium-laser-1', {
      location: 'center_torso',
    });
    const target = makeUnit('e1', GameSide.Opponent, { q: 0, r: -2 });
    const ally = makeUnit('p2', GameSide.Player, { q: 0, r: -1 });

    // 1. Duplicate declaration on surviving sibling: first fires, second hits InvalidTarget (duplicate).
    const duplicate = runScenario({
      state: makeState({
        p1: makeUnit(
          'p1',
          GameSide.Player,
          { q: 0, r: 0 },
          {
            componentDamage: {
              ...DEFAULT_COMPONENT_DAMAGE,
              weaponsDestroyed: ['Medium Laser'],
            },
          },
        ),
        e1: target,
      }),
      weaponsByUnit: new Map([
        ['p1', [ml0, ml1]],
        ['e1', []],
      ]),
      plans: {
        p1: {
          targetId: 'e1',
          weapons: ['medium-laser-1', 'medium-laser-1'],
        },
      },
    });
    expect(declaredPayloads(duplicate.events).map((p) => p.weapons)).toEqual([
      ['medium-laser-1'],
    ]);
    expect(invalidPayloads(duplicate.events)).toEqual([
      expect.objectContaining({
        weaponId: 'medium-laser-1',
        reason: 'InvalidTarget',
        details: expect.stringContaining('Duplicate weapon instance'),
      }),
    ]);

    // 2. Surviving sibling jammed: ml0 -> WeaponDestroyed, ml1 -> WeaponJammed (NOT WeaponDestroyed), 0 dice.
    const jammedSibling = runScenario({
      state: makeState({
        p1: makeUnit(
          'p1',
          GameSide.Player,
          { q: 0, r: 0 },
          {
            componentDamage: {
              ...DEFAULT_COMPONENT_DAMAGE,
              weaponsDestroyed: ['Medium Laser'],
            },
            jammedWeapons: ['medium-laser-1'],
          },
        ),
        e1: target,
      }),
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
    expect(
      invalidPayloads(jammedSibling.events).map((p) => ({
        weaponId: p.weaponId,
        reason: p.reason,
      })),
    ).toEqual([
      { weaponId: 'medium-laser-0', reason: 'WeaponDestroyed' },
      { weaponId: 'medium-laser-1', reason: 'WeaponJammed' },
    ]);
    expect(jammedSibling.random.rollsConsumed).toBe(0);

    // 3. Surviving ammo weapon with 0 rounds: srm-2-0 -> WeaponDestroyed, srm-2-1 -> OutOfAmmo.
    const srm0 = makeSrm2('srm-2-0');
    const srm1 = makeSrm2('srm-2-1');
    const emptyBin: IAmmoSlotState = {
      binId: 'srm-2-bin-1',
      weaponType: 'srm-2',
      location: 'right_torso',
      remainingRounds: 0,
      maxRounds: 50,
      isExplosive: true,
    };
    const outOfAmmoSibling = runScenario({
      state: makeState({
        p1: makeUnit(
          'p1',
          GameSide.Player,
          { q: 0, r: 0 },
          {
            componentDamage: {
              ...DEFAULT_COMPONENT_DAMAGE,
              weaponsDestroyed: ['SRM 2'],
            },
            ammoState: { [emptyBin.binId]: emptyBin },
          },
        ),
        e1: target,
      }),
      weaponsByUnit: new Map([
        ['p1', [srm0, srm1]],
        ['e1', []],
      ]),
      plans: {
        p1: {
          targetId: 'e1',
          weapons: ['srm-2-0', 'srm-2-1'],
        },
      },
    });
    expect(
      invalidPayloads(outOfAmmoSibling.events).map((p) => ({
        weaponId: p.weaponId,
        reason: p.reason,
      })),
    ).toEqual([
      { weaponId: 'srm-2-0', reason: 'WeaponDestroyed' },
      { weaponId: 'srm-2-1', reason: 'OutOfAmmo' },
    ]);
    expect(declaredPayloads(outOfAmmoSibling.events)).toEqual([]);

    // 4. Target validation still runs BEFORE weapon legality (friendly target -> InvalidTarget, not WeaponDestroyed).
    const friendlyTarget = runScenario({
      state: makeState({
        p1: makeUnit(
          'p1',
          GameSide.Player,
          { q: 0, r: 0 },
          {
            componentDamage: {
              ...DEFAULT_COMPONENT_DAMAGE,
              weaponsDestroyed: ['Medium Laser'],
            },
          },
        ),
        p2: ally,
      }),
      weaponsByUnit: new Map([
        ['p1', [ml0, ml1]],
        ['p2', []],
      ]),
      plans: {
        p1: {
          targetId: 'p2',
          weapons: ['medium-laser-0'],
        },
      },
    });
    expect(invalidPayloads(friendlyTarget.events)).toEqual([
      expect.objectContaining({
        targetId: 'p2',
        weaponId: 'medium-laser-0',
        reason: 'InvalidTarget',
      }),
    ]);

    // 5. Direct declareWeaponAttackMount caller passing weaponsByUnit (without hydratedWeapons) resolves full stable roster.
    const directAttacker = makeUnit(
      'p1',
      GameSide.Player,
      { q: 0, r: 0 },
      {
        componentDamage: {
          ...DEFAULT_COMPONENT_DAMAGE,
          weaponsDestroyed: ['Medium Laser'],
        },
      },
    );
    const directState = makeState({ p1: directAttacker, e1: target });
    const directEvents: IGameEvent[] = [];
    const directRandom = new CountingRandom(4);
    const directResult = declareWeaponAttackMount({
      currentState: directState,
      events: directEvents,
      gameId: directState.gameId,
      unitId: 'p1',
      weaponId: 'medium-laser-1',
      attackEvent: {
        type: GameEventType.AttackDeclared,
        payload: {
          attackerId: 'p1',
          targetId: 'e1',
          weapons: ['medium-laser-1'],
        },
      },
      weaponLookup: new Map([['medium-laser-1', ml1]]),
      weaponsByUnit: new Map([['p1', [ml0, ml1]]]),
      d6Roller: () => Math.floor(directRandom.next() * 6) + 1,
      getOrSeedManifest: createWeaponAttackManifestResolver(undefined),
    });
    expect(directResult?.targetId).toBe('e1');
    expect(invalidPayloads(directEvents)).toEqual([]);
    expect(declaredPayloads(directEvents).map((p) => p.weapons)).toEqual([
      ['medium-laser-1'],
    ]);
  });
});
