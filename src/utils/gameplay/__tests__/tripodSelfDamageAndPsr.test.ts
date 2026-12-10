/**
 * Tripod self-damage, PSR bonus, stand-up profile, MASC/mine leg coverage and
 * replay shape (PR #3524 review round 1).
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

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { standUpCapabilityFromUnitData } from '@/engine/adapters/CompendiumAdapter.movementProfiles';
import { gameUnitsWithAdaptedCombatSeeds } from '@/engine/InteractiveSession.setup';
import { gameUnitSchema } from '@/lib/events/replay/CombatLifecycleSharedSchemas';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { applyMASCFailureCriticalDamage } from '@/simulation/runner/phases/movementEnhancementFailureDamage';
import { applyMineDamageToBattleMech } from '@/simulation/runner/phases/movementMineDamage';
import { applyDfaAttackerLegDamage } from '@/simulation/runner/phases/physicalAttackDamage';
import { hydrateCriticalSlotManifestFromFullUnit } from '@/simulation/runner/UnitHydrationCriticalSlots';
import { createHydratedUnitState } from '@/simulation/runner/UnitHydrationState';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  PSRTrigger,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createGameSession } from '@/utils/gameplay/gameSessionCore';
import { appendPhysicalAttackDamageEvents } from '@/utils/gameplay/gameSessionPhysicalDamageEvents';
import { appendDfaMissFallDamage } from '@/utils/gameplay/gameSessionPhysicalDfaMiss';
import { deriveState } from '@/utils/gameplay/gameState';
import { baseGameUnit } from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';
import { DEFAULT_COMPONENT_DAMAGE } from '@/utils/gameplay/gameState/initialization';
import { rollStuckRecoveryPSR } from '@/utils/gameplay/movement/stuckRecovery';
import { resolveDfaMissFallDamage } from '@/utils/gameplay/physicalAttacks';
import {
  createDamagePSR,
  resolveAllPSRs,
  resolvePSR,
} from '@/utils/gameplay/pilotingSkillRolls';
import { projectStandUpPsr } from '@/utils/gameplay/standUpRules';

const catalog = getNodeCanonicalUnitService();

function loadCatalogUnit(id: string) {
  const unit = catalog.getByIdSync(id);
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
  return createHydratedUnitState({
    runnerUnitId: id,
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    fullUnit: loadCatalogUnit('battle-tripod-r-h3l-2x'),
    aiWeapons: [],
  });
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

function seededTripodGameUnit(id: string, side: GameSide) {
  const adapted = adaptUnitFromData(loadCatalogUnit('ares-ars-v1-zeus'), {
    side,
  });
  const [seeded] = gameUnitsWithAdaptedCombatSeeds(
    [baseGameUnit({ id, side, unitType: UnitType.BATTLEMECH })],
    [],
    [{ ...adapted, id }],
  );
  return seeded;
}

function tripodSession() {
  return createGameSession(
    {
      mapRadius: 10,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [
      seededTripodGameUnit('attacker', GameSide.Player),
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
    const fall = resolveDfaMissFallDamage(
      60,
      Facing.North,
      cyclingD6([2, 3, 3]),
      {
        isTripod: true,
      },
    );
    expect(fall.clusters.length).toBeGreaterThan(0);
    expect(fall.clusters.every((c) => c.location === 'center_leg')).toBe(true);

    const biped = resolveDfaMissFallDamage(60, Facing.North, cyclingD6([2, 3]));
    expect(biped.clusters.every((c) => c.location === 'right_leg')).toBe(true);
  });

  it('interactive missed-DFA fall reads the attacker tripod flag and records center_leg damage', () => {
    const session = tripodSession();
    expect(session.currentState.units.attacker.isTripod).toBe(true);
    const next = appendDfaMissFallDamage(session, {
      turn: 1,
      attackerId: 'attacker',
      attackerTonnage: 135,
      attackerPilotingSkill: 4,
      attackerFacing: Facing.North,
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

  it('runner DFA attacker leg damage still alternates left/right for non-tripods without rolling', () => {
    const events: IGameEvent[] = [];
    const biped = { ...runnerTripod('attacker'), isTripod: undefined };
    applyDfaAttackerLegDamage({
      state: runnerState({ attacker: biped }),
      events,
      gameId: 'tripod-round1',
      unitId: 'attacker',
      clusters: [5, 5],
      d6Roller: scriptedD6([]),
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
        attackerDamage: 0,
        attackerLegDamagePerLeg: 5,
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

describe('S3: tripod PSR bonus (-1 while no leg is bad)', () => {
  const psr = createDamagePSR('tripod');

  it('resolvePSR applies -1 once for a tripod with every leg intact', () => {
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
    ]);
    expect(result.targetNumber).toBe(4);
  });

  it('drops the bonus once any leg, including the center leg, is destroyed', () => {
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
      expect(result.results[0].targetNumber).toBe(5);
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
    expect(result.targetNumber).toBe(5);
  });

  it('reaches the runner stuck-recovery PSR and the interactive stand-up projection', () => {
    const tripod = runnerTripod();
    const stuck = rollStuckRecoveryPSR({
      unit: tripod,
      psr,
      piloting: 5,
      componentDamage: DEFAULT_COMPONENT_DAMAGE,
      d6Roller: scriptedD6([3, 3]),
    });
    expect(stuck.targetNumber).toBe(4);

    const projection = projectStandUpPsr({
      unitState: tripod,
      unitPiloting: 5,
    });
    expect(projection.modifierDetails.some((d) => /Tripod bonus/.test(d))).toBe(
      true,
    );
    const legless = projectStandUpPsr({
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
    const result = applyMASCFailureCriticalDamage({
      unit: runnerTripod(),
      unitId: 'tripod',
      manifest,
      componentDamage: DEFAULT_COMPONENT_DAMAGE,
      slotRoller: cyclingD6([1, 1]),
    });
    expect(result.manifest.center_leg.some((slot) => slot.destroyed)).toBe(
      true,
    );
    expect(result.manifest.left_leg.some((slot) => slot.destroyed)).toBe(true);
    expect(result.manifest.right_leg.some((slot) => slot.destroyed)).toBe(true);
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
