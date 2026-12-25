/**
 * Tripod self-damage, PSR bonus, stand-up profile, MASC/mine leg coverage and
 * replay shape (PR #3524 review rounds 1 and 2). Round 2: interactive DFA and
 * charge self-damage clusters resolve against the attacker as the previous
 * cluster left it, as the runner does, and both PSR batches carry the bonus.
 *
 * Rules oracle: pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587
 * - `TWGameManager.java:17199-17204`: DFA attacker leg damage rolls
 *   `rollHitLocation(HIT_KICK, SIDE_FRONT)` per 5-point cluster
 * - `TripodMek.java:673-722`: tripod kick table (RL / CL / LL on 1-2 / 3-4 / 5-6)
 * - `TripodMek.java:396-591`: tripod leg slot split on the normal tables
 * - `TripodMek.java:287-289`: -1 "tripod bonus" while `countBadLegs() == 0`
 * - `TWRulesEquipment.java:299-312`: MASC failure crits on every leg
 */
import type {
  IGameEvent,
  IGameState,
  IPhysicalAttackDeclaredPayload,
  IUnitGameState,
} from '@/types/gameplay';

import { catalogUnitById } from '@/__tests__/helpers/catalogUnits.test-helpers';
import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { standUpCapabilityFromUnitData } from '@/engine/adapters/CompendiumAdapter.movementProfiles';
import { gameUnitsWithAdaptedCombatSeeds } from '@/engine/InteractiveSession.setup';
import { gameUnitSchema } from '@/lib/events/replay/CombatLifecycleSharedSchemas';
import { applyMineDamageToBattleMech } from '@/simulation/runner/phases/movementMines';
import { applyDfaAttackerLegDamage } from '@/simulation/runner/phases/physicalAttackDamage';
import { resolveRunnerPSRs } from '@/simulation/runner/phases/psrEdgeRerolls';
import { applyRunnerCombatLog } from '@/simulation/runner/phases/runnerUnitFall';
import { runnerConstruction } from '@/simulation/runner/SimulationRunner.nativeUnits';
import { hydrateCriticalSlotManifestFromFullUnit } from '@/simulation/runner/UnitHydrationCriticalSlots';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  MovementType,
  PSRTrigger,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { resolveFall } from '@/utils/gameplay/fallMechanics';
import {
  createDamageAppliedEvent,
  createPSRTriggeredEvent,
  createUnitStoodEvent,
} from '@/utils/gameplay/gameEvents';
import {
  appendEvent,
  createGameSession,
} from '@/utils/gameplay/gameSessionCore';
import { appendPhysicalAttackDamageEvents } from '@/utils/gameplay/gameSessionPhysicalDamageEvents';
import { appendDfaMissFallDamage } from '@/utils/gameplay/gameSessionPhysicalFalls';
import { resolvePendingPSRs } from '@/utils/gameplay/gameSessionPSRResolution';
import { deriveState } from '@/utils/gameplay/gameState';
import { baseGameUnit } from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';
import { DEFAULT_COMPONENT_DAMAGE } from '@/utils/gameplay/gameState/initialization';
import { rollStuckRecoveryPSR } from '@/utils/gameplay/movement/stuckRecovery';
import { appendMovementBoosterChecks } from '@/utils/gameplay/movementBoosterCheck';
import {
  createDamagePSR,
  resolveAllPSRs,
  resolvePSR,
} from '@/utils/gameplay/pilotingSkillRolls';
import { projectStandUpPsr } from '@/utils/gameplay/standUpRules';

function loadCatalogUnit(id: string) {
  const unit = catalogUnitById(id);
  if (!unit) throw new Error(`Missing catalog fixture: ${id}`);
  return unit;
}

function scriptedD6(values: readonly number[]): () => number {
  let index = 0;
  return () => {
    if (index >= values.length) {
      throw new Error(`Scripted roller exhausted after ${values.length} rolls`);
    }
    return values[index++];
  };
}

function cyclingD6(values: readonly number[]): () => number {
  let index = 0;
  return () => values[index++ % values.length];
}

function runnerTripod(id = 'tripod'): IUnitGameState {
  return runnerConstruction({
    runnerUnitId: id,
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    fullUnit: loadCatalogUnit('battle-tripod-r-h3l-2x'),
  }).state;
}

function runnerState(units: Record<string, IUnitGameState>): IGameState {
  return {
    gameId: 'tripod-round1',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.PhysicalAttack,
    activationIndex: 0,
    units,
    turnEvents: [],
  };
}

function damagedLocations(events: readonly IGameEvent[], unitId: string) {
  return events
    .filter(
      (e) =>
        e.type === GameEventType.DamageApplied &&
        (e.payload as { unitId: string }).unitId === unitId &&
        (e.payload as { damage: number }).damage > 0,
    )
    .map((e) => (e.payload as { location: string }).location);
}

function seededTripodGameUnit(
  id: string,
  side: GameSide,
  catalogId = 'ares-ars-v1-zeus',
) {
  const adapted = adaptUnitFromData(loadCatalogUnit(catalogId), {
    side,
  });
  const [seeded] = gameUnitsWithAdaptedCombatSeeds(
    [baseGameUnit({ id, side, unitType: UnitType.BATTLEMECH })],
    [],
    [{ ...adapted, id }],
  );
  return seeded;
}

function tripodSession(attackerCatalogId = 'ares-ars-v1-zeus') {
  return createGameSession(
    {
      mapRadius: 10,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [
      seededTripodGameUnit('attacker', GameSide.Player, attackerCatalogId),
      baseGameUnit({
        id: 'target',
        side: GameSide.Opponent,
        unitType: UnitType.BATTLEMECH,
      }),
    ],
  );
}

describe('S1: tripod DFA self-damage reaches the center leg', () => {
  it('missed-DFA fall clusters use the tripod leg split (rear 5 -> leg slot, d6 3 -> center_leg)', () => {
    const drop = { height: 2, fallRoll: 4 };
    const fall = resolveFall(60, Facing.North, cyclingD6([2, 3, 3]), {
      ...drop,
      isTripod: true,
    });
    expect(fall.clusters.length).toBeGreaterThan(0);
    expect(fall.clusters.every((c) => c.location === 'center_leg')).toBe(true);

    const biped = resolveFall(60, Facing.North, cyclingD6([2, 3]), drop);
    expect(biped.clusters.every((c) => c.location === 'right_leg')).toBe(true);
  });

  it('interactive missed-DFA fall reads the attacker tripod flag and records center_leg damage', () => {
    const session = tripodSession();
    expect(session.currentState.units.attacker.isTripod).toBe(true);
    const next = appendDfaMissFallDamage(session, {
      attackerId: 'attacker',
      attackerTonnage: 135,
      attackerPilotingSkill: 4,
      d6Roller: cyclingD6([2, 3, 3]),
    });
    const locations = damagedLocations(next.events, 'attacker');
    expect(locations.length).toBeGreaterThan(0);
    expect(locations.every((l) => l === 'center_leg')).toBe(true);
  });

  it('runner DFA attacker leg damage rolls the tripod kick table per cluster', () => {
    const events: IGameEvent[] = [];
    applyDfaAttackerLegDamage({
      state: runnerState({ attacker: runnerTripod('attacker') }),
      events,
      gameId: 'tripod-round1',
      unitId: 'attacker',
      clusters: [5, 5, 2],
      d6Roller: scriptedD6([3, 1, 6]),
    });
    expect(damagedLocations(events, 'attacker')).toEqual([
      'center_leg',
      'right_leg',
      'left_leg',
    ]);
  });

  it('runner DFA attacker leg damage rolls the biped front kick table per cluster (Mek.java:2990-3003)', () => {
    const events: IGameEvent[] = [];
    const biped = { ...runnerTripod('attacker'), isTripod: undefined };
    applyDfaAttackerLegDamage({
      state: runnerState({ attacker: biped }),
      events,
      gameId: 'tripod-round1',
      unitId: 'attacker',
      clusters: [5, 5],
      // d6 4 -> left leg, d6 1 -> right leg.
      d6Roller: scriptedD6([4, 1]),
    });
    expect(damagedLocations(events, 'attacker')).toEqual([
      'left_leg',
      'right_leg',
    ]);
  });

  it('interactive DFA attacker leg damage rolls the tripod kick table and stores the location', () => {
    const session = tripodSession();
    const payload: IPhysicalAttackDeclaredPayload = {
      attackerId: 'attacker',
      targetId: 'target',
      attackType: 'dfa',
      toHitNumber: 7,
    };
    const next = appendPhysicalAttackDamageEvents({
      session,
      turn: 1,
      payload,
      result: {
        attackType: 'dfa',
        toHitNumber: 7,
        roll: 12,
        hit: true,
        targetDamage: 0,
        attackerDamage: 10,
        targetPSR: false,
        attackerPSR: false,
        attackerPSRModifier: 0,
        targetDisplaced: false,
      },
      attackerState: session.currentState.units.attacker,
      targetState: session.currentState.units.target,
      d6Roller: scriptedD6([4, 2]),
    });
    expect(damagedLocations(next.events, 'attacker')).toEqual([
      'center_leg',
      'right_leg',
    ]);
  });
});

// Every total below also has the dedicated pilot's -1 (TripodMek.java:274-281).
describe('S3: tripod PSR bonus (-1 while no leg is bad)', () => {
  const psr = createDamagePSR('tripod'); // +1 of its own

  it('resolvePSR applies the leg bonus and the dedicated pilot once each with every leg intact', () => {
    const result = resolvePSR({
      pilotingSkill: 5,
      psr,
      componentDamage: DEFAULT_COMPONENT_DAMAGE,
      pilotWounds: 0,
      diceRoller: scriptedD6([3, 3]),
      isTripodMek: true,
      destroyedLocations: [],
    });
    expect(result.modifiers.filter((m) => m.value === -1)).toEqual([
      { name: 'Tripod bonus', value: -1, source: 'tripod' },
      { name: 'Dedicated pilot', value: -1, source: 'cockpit' },
    ]);
    expect(result.targetNumber).toBe(4);
  });

  it('turns the bonus into +5 once any leg, including the center leg, is destroyed', () => {
    for (const leg of ['center_leg', 'left_leg', 'right_leg']) {
      const result = resolveAllPSRs({
        pilotingSkill: 5,
        pendingPSRs: [psr],
        componentDamage: DEFAULT_COMPONENT_DAMAGE,
        pilotWounds: 0,
        diceRoller: scriptedD6([3, 3]),
        isTripodMek: true,
        destroyedLocations: [leg],
      });
      expect(result.results[0].targetNumber).toBe(10);
    }
  });

  it('gives non-tripods no bonus', () => {
    const result = resolvePSR({
      pilotingSkill: 5,
      psr,
      componentDamage: DEFAULT_COMPONENT_DAMAGE,
      pilotWounds: 0,
      diceRoller: scriptedD6([3, 3]),
      destroyedLocations: [],
    });
    expect(result.targetNumber).toBe(6);
  });

  it('reaches the runner stuck-recovery PSR and the interactive stand-up projection', () => {
    const tripod = runnerTripod();
    const stuck = rollStuckRecoveryPSR({
      grid: undefined,
      unit: tripod,
      psr,
      piloting: 5,
      componentDamage: DEFAULT_COMPONENT_DAMAGE,
      optionalRules: undefined,
      d6Roller: scriptedD6([3, 3]),
    });
    expect(stuck.targetNumber).toBe(4);

    const projection = projectStandUpPsr({
      grid: undefined,
      unitState: tripod,
      unitPiloting: 5,
    });
    expect(projection.modifierDetails.some((d) => /Tripod bonus/.test(d))).toBe(
      true,
    );
    const legless = projectStandUpPsr({
      grid: undefined,
      unitState: { ...tripod, destroyedLocations: ['center_leg'] },
      unitPiloting: 5,
    });
    expect(legless.modifierDetails.some((d) => /Tripod bonus/.test(d))).toBe(
      false,
    );
  });
});

describe('S4: stand-up leg profile comes from the tripod identity owner', () => {
  it('a unit marked only isTripod gets the tripod stand-up profile', () => {
    expect(
      standUpCapabilityFromUnitData({ isTripod: true })?.standUpLegProfile,
    ).toBe('tripod');
    expect(
      standUpCapabilityFromUnitData({ configuration: 'Tripod' })
        ?.standUpLegProfile,
    ).toBe('tripod');
    expect(
      standUpCapabilityFromUnitData({ standUpLegProfile: 'TripodOmniMek' })
        ?.standUpLegProfile,
    ).toBe('tripod');
    expect(standUpCapabilityFromUnitData({ configuration: 'Biped' })).toBe(
      undefined,
    );
  });
});

describe('Center-leg coverage: MASC failure, mines, replay shape', () => {
  it('MASC failure rolls a critical slot on the tripod center leg', () => {
    const fullUnit = loadCatalogUnit('battle-tripod-r-h3l-2x');
    const manifest = hydrateCriticalSlotManifestFromFullUnit(fullUnit);
    if (!manifest) throw new Error('battle tripod has no critical manifest');
    expect(manifest.center_leg?.length).toBeGreaterThan(0);
    const slots = new Map([['tripod', manifest]]);
    const unit = { ...runnerTripod(), hasMASC: true, activeMASC: true };
    applyRunnerCombatLog(
      runnerState({ tripod: unit }),
      { events: [], gameId: 'tripod-round1', manifestsByUnit: slots },
      'tripod',
      (log) =>
        appendMovementBoosterChecks(
          log,
          {
            unit,
            capability: { walkMP: 3, runMP: 6, unboostedRunMP: 5, jumpMP: 0 },
            movementType: MovementType.Run,
            mpUsed: 6,
            heatPenalty: 0,
          },
          () => cyclingD6([1, 1]),
        ).session.events,
    );
    for (const leg of ['left_leg', 'right_leg', 'center_leg']) {
      expect(slots.get('tripod')?.[leg].some((slot) => slot.destroyed)).toBe(
        true,
      );
    }
  });

  it('a minefield damages all three tripod legs and queues the leg-damage PSR from the center leg', () => {
    const tripod = runnerTripod();
    const armorOnlyLegs = {
      ...tripod,
      armor: { ...tripod.armor, left_leg: 20, right_leg: 20, center_leg: 0 },
    };
    const events: IGameEvent[] = [];
    const next = applyMineDamageToBattleMech({
      currentState: runnerState({ tripod: armorOnlyLegs }),
      events,
      gameId: 'tripod-round1',
      unitId: 'tripod',
      damagePerLeg: 4,
      // The breached center leg rolls for criticals; snake eyes find none.
      d6Roller: () => 1,
      phase: GamePhase.Movement,
    });
    expect(damagedLocations(events, 'tripod')).toEqual([
      'left_leg',
      'right_leg',
      'center_leg',
    ]);
    expect(next.units.tripod.structure.center_leg).toBe(
      tripod.structure.center_leg - 4,
    );
    expect(
      next.units.tripod.pendingPSRs?.some(
        (p) => p.reasonCode === PSRTrigger.LegDamage,
      ),
    ).toBe(true);
  });

  it('GameCreated carries isTripod through the replay schema and rebuilds it on replay; non-tripods stay flagless', () => {
    const session = tripodSession();
    const created = session.events.find(
      (e) => e.type === GameEventType.GameCreated,
    );
    const createdUnits = (created?.payload as { units: unknown[] }).units;
    const [tripodUnit, bipedUnit] = createdUnits.map((u) =>
      gameUnitSchema.parse(u),
    );
    expect(tripodUnit.isTripod).toBe(true);
    expect('isTripod' in bipedUnit).toBe(false);

    const replayed = deriveState(session.id, session.events);
    expect(replayed.units.attacker.isTripod).toBe(true);
    expect('isTripod' in replayed.units.target).toBe(false);
    expect(replayed.units.attacker).toEqual(
      session.currentState.units.attacker,
    );
  });
});

function locationPoints(state: IGameState, unitId: string, location: string) {
  const unit = state.units[unitId];
  return (
    ((unit.armor as Record<string, number>)[location] ?? 0) +
    ((unit.structure as Record<string, number>)[location] ?? 0)
  );
}

const SELF_DAMAGE_RESULT = {
  toHitNumber: 7,
  roll: 12,
  hit: true,
  targetDamage: 0,
  attackerDamage: 0,
  targetPSR: false,
  attackerPSR: false,
  attackerPSRModifier: 0,
  targetDisplaced: false,
} as const;

describe('Round 2: interactive self-damage clusters build on each other', () => {
  it('two DFA clusters on the tripod center leg take all 10 points, as in the runner, and replay agrees', () => {
    const session = tripodSession();
    const before = locationPoints(
      session.currentState,
      'attacker',
      'center_leg',
    );
    const next = appendPhysicalAttackDamageEvents({
      session,
      turn: 1,
      payload: {
        attackerId: 'attacker',
        targetId: 'target',
        attackType: 'dfa',
        toHitNumber: 7,
      },
      result: {
        ...SELF_DAMAGE_RESULT,
        attackType: 'dfa',
        attackerDamage: 10,
      },
      attackerState: session.currentState.units.attacker,
      targetState: session.currentState.units.target,
      d6Roller: scriptedD6([3, 4]),
    });
    expect(before).toBe(84);
    expect(locationPoints(next.currentState, 'attacker', 'center_leg')).toBe(
      74,
    );
    expect(
      locationPoints(
        deriveState(next.id, next.events),
        'attacker',
        'center_leg',
      ),
    ).toBe(74);

    const runner = applyDfaAttackerLegDamage({
      state: runnerState({
        attacker: runnerConstruction({
          runnerUnitId: 'attacker',
          side: GameSide.Player,
          position: { q: 0, r: 0 },
          fullUnit: loadCatalogUnit('ares-ars-v1-zeus'),
        }).state,
      }),
      events: [],
      gameId: 'tripod-round2',
      unitId: 'attacker',
      clusters: [5, 5],
      d6Roller: scriptedD6([3, 4]),
    });
    expect(locationPoints(runner, 'attacker', 'center_leg')).toBe(74);
  });

  it('a biped over 50 t takes every DFA point on the legs its kick-table rolls pick', () => {
    const session = tripodSession('atlas-as7-d');
    expect(session.currentState.units.attacker.isTripod).toBeUndefined();
    const leftBefore = locationPoints(
      session.currentState,
      'attacker',
      'left_leg',
    );
    const rightBefore = locationPoints(
      session.currentState,
      'attacker',
      'right_leg',
    );
    const next = appendPhysicalAttackDamageEvents({
      session,
      turn: 1,
      payload: {
        attackerId: 'attacker',
        targetId: 'target',
        attackType: 'dfa',
        toHitNumber: 7,
      },
      result: {
        ...SELF_DAMAGE_RESULT,
        attackType: 'dfa',
        attackerDamage: 16,
      },
      attackerState: session.currentState.units.attacker,
      targetState: session.currentState.units.target,
      d6Roller: scriptedD6([4, 1, 4, 1]),
    });
    // 16 points -> clusters 5, 5, 5, 1 on d6 4, 1, 4, 1: left, right, left, right.
    expect(
      leftBefore - locationPoints(next.currentState, 'attacker', 'left_leg'),
    ).toBe(10);
    expect(
      rightBefore - locationPoints(next.currentState, 'attacker', 'right_leg'),
    ).toBe(6);
    expect(deriveState(next.id, next.events).units.attacker).toEqual(
      next.currentState.units.attacker,
    );
  });

  it('two charge self-damage clusters on the same location take all 10 points', () => {
    const session = tripodSession('atlas-as7-d');
    const next = appendPhysicalAttackDamageEvents({
      session,
      turn: 1,
      payload: {
        attackerId: 'attacker',
        targetId: 'target',
        attackType: 'charge',
        toHitNumber: 7,
      },
      result: {
        ...SELF_DAMAGE_RESULT,
        attackType: 'charge',
        attackerDamage: 10,
      },
      attackerState: session.currentState.units.attacker,
      targetState: session.currentState.units.target,
      d6Roller: scriptedD6([3, 3]),
    });
    // Punch table d6 3 -> center torso, twice.
    expect(damagedLocations(next.events, 'attacker')).toEqual([
      'center_torso',
      'center_torso',
    ]);
    expect(
      locationPoints(session.currentState, 'attacker', 'center_torso') -
        locationPoints(next.currentState, 'attacker', 'center_torso'),
    ).toBe(10);
    expect(deriveState(next.id, next.events).units.attacker).toEqual(
      next.currentState.units.attacker,
    );
  });
});

describe('Round 2: the tripod PSR bonus reaches both PSR batches', () => {
  const psr = createDamagePSR('tripod');

  it('runner batch (resolveRunnerPSRs) applies the -1 leg bonus with every leg intact and +5 once a leg is destroyed', () => {
    const batch = (unit: IUnitGameState) =>
      resolveRunnerPSRs({
        grid: undefined,
        unit,
        pendingPSRs: [psr],
        componentDamage: DEFAULT_COMPONENT_DAMAGE,
        pilotingSkill: 5,
        d6Roller: scriptedD6([6, 6]),
      }).results[0].targetNumber;
    expect(batch(runnerTripod())).toBe(4);
    expect(
      batch({ ...runnerTripod(), destroyedLocations: ['center_leg'] }),
    ).toBe(10);
  });

  it('interactive batch (resolvePendingPSRs) applies the -1 leg bonus with every leg intact and +5 once a leg is destroyed', () => {
    const boxcars = () => ({
      dice: [6, 6],
      total: 12,
      isSnakeEyes: false,
      isBoxcars: true,
    });
    const withDamagePsr = (session: ReturnType<typeof tripodSession>) =>
      appendEvent(
        session,
        createPSRTriggeredEvent({
          gameId: session.id,
          sequence: session.events.length,
          turn: 1,
          phase: session.currentState.phase,
          unitId: 'attacker',
          reason: 'Damage',
          additionalModifier: 0,
          triggerSource: 'damage',
        }),
      );
    const resolvedTargetNumber = (
      session: ReturnType<typeof tripodSession>,
    ) => {
      const resolved = resolvePendingPSRs(session, boxcars).events.filter(
        (e) =>
          e.type === GameEventType.PSRResolved &&
          (e.payload as { unitId: string }).unitId === 'attacker',
      );
      return resolved.map(
        (e) => (e.payload as { targetNumber: number }).targetNumber,
      );
    };

    const intact = withDamagePsr(tripodSession());
    expect(resolvedTargetNumber(intact)).toEqual([3]);

    const base = tripodSession();
    const oneLegShort = appendEvent(
      base,
      createDamageAppliedEvent({
        gameId: base.id,
        sequence: base.events.length,
        turn: 1,
        unitId: 'attacker',
        location: 'center_leg',
        damage: 84,
        armorRemaining: 0,
        structureRemaining: 0,
        locationDestroyed: true,
      }),
    );
    // It fell for the leg and is up again.
    const legless = withDamagePsr(
      appendEvent(
        oneLegShort,
        createUnitStoodEvent(
          base.id,
          oneLegShort.events.length,
          1,
          base.currentState.phase,
          'attacker',
          12,
          9,
        ),
      ),
    );
    expect(legless.currentState.units.attacker.destroyedLocations).toContain(
      'center_leg',
    );
    expect(resolvedTargetNumber(legless)).toEqual([9]);
  });
});
