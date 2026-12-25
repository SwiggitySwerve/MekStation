import type { IUnitGameState } from '@/types/gameplay';
import type { MechCrewRole } from '@/types/pilot/MechCrewType';

import { GamePhase } from '@/types/gameplay';
import { itemAt } from '@/utils/indexed';

import type { D6Roller } from '../diceTypes';
import type {
  CoreRoll,
  IPilotDamageResultWithState,
  IUnitDamageState,
  PilotDamageSource,
} from './types';

import { crewRoster, type CrewRoster, withCrewHit } from '../crewSeats';
import { roll2d6 } from '../hitLocation';
import { hasSPA } from '../spaModifiers';
import {
  createEdgeState,
  getConsciousnessCheckModifier,
  resolveEdgeBattleMechTrigger,
} from '../spaModifiers';
import { PILOT_DEATH_WOUND_THRESHOLD } from './constants';

/** Either trigger rerolls a knock-out, once per hit (RulesPilot.java:108-109). */
const PILOT_KO_EDGE_TRIGGERS = ['edge_when_ko', 'edge_when_aero_ko'] as const;
type PilotKoEdgeTrigger = (typeof PILOT_KO_EDGE_TRIGGERS)[number];

interface IPilotConsciousnessEdgeOptions {
  readonly edgePointsRemaining?: number;
  readonly turn?: number;
  readonly unitId?: string;
  /** `false` for a pilot who is out already: no roll is made. */
  readonly pilotConscious?: boolean;
  /** Absent unless the Core rule is played. */
  readonly coreRoll?: CoreRoll;
  /** A crew of several: each one awake rolls. Empty for a lone pilot. */
  readonly crew?: CrewRoster;
}

/** What a unit's pilot rolls with to stay awake after a wound in this phase. */
export function consciousnessOptions(
  unit: Pick<
    IUnitGameState,
    | 'id'
    | 'edgePointsRemaining'
    | 'pilotConscious'
    | 'crewType'
    | 'crewSeats'
    | 'pilotExtraHits'
    | 'coreConsciousness'
  >,
  turn: number,
  phase: GamePhase,
): IPilotConsciousnessEdgeOptions {
  return {
    edgePointsRemaining: unit.edgePointsRemaining,
    turn,
    unitId: unit.id,
    pilotConscious: unit.pilotConscious,
    crew: crewRoster(unit),
    coreRoll: coreRollIn(unit, phase),
  };
}

/** When the Core rule has a wound of this phase rolled for, if it is played. */
export function coreRollIn(
  { coreConsciousness }: Pick<IUnitGameState, 'coreConsciousness'>,
  phase: GamePhase,
): CoreRoll | undefined {
  if (!coreConsciousness) return undefined;
  return phase === GamePhase.Movement ? 'once' : 'owed';
}

interface IPilotConsciousnessCheckResult {
  readonly consciousnessCheckRequired: boolean;
  readonly consciousnessRoll?: ReturnType<typeof roll2d6>;
  readonly consciousnessTarget?: number;
  readonly conscious?: boolean;
  readonly knockedOutRoles?: readonly MechCrewRole[];
  /** What the pilot of a crew has on top of the crew's hits. */
  readonly pilotExtraHits?: number;
  readonly edgeReroll?: boolean;
  readonly edgeSuperseded?: boolean;
  readonly edgeTrigger?: PilotKoEdgeTrigger;
  readonly edgePointsRemaining?: number;
  readonly supersededConsciousnessRoll?: ReturnType<typeof roll2d6>;
}

interface IPilotWakeUpCheckResult {
  readonly wakeUpCheckRequired: boolean;
  readonly wakeUpRoll?: ReturnType<typeof roll2d6>;
  readonly wakeUpTarget?: number;
  readonly conscious?: boolean;
}

const CONSCIOUSNESS_TARGETS = [3, 5, 7, 10, 11] as const;

/**
 * Roll needed to stay conscious on the pilot's nth hit (MegaMek
 * RulesCharts.java:53 escalatingFailure; every hit past the fifth is 11).
 */
export function consciousnessTargetForHits(totalHits: number): number {
  const index = Math.min(totalHits, CONSCIOUSNESS_TARGETS.length) - 1;
  return itemAt(CONSCIOUSNESS_TARGETS, Math.max(0, index));
}

function getConsciousnessTarget(
  totalWounds: number,
  pilotAbilities: readonly string[],
  pilotToughness: number,
): number {
  return (
    consciousnessTargetForHits(totalWounds) +
    getConsciousnessCheckModifier(pilotAbilities) -
    // RulesPilot.java:72: a score below 0 makes it harder.
    Math.trunc(pilotToughness)
  );
}

/**
 * Rolls once for each hit just taken and stops at the first failure (MegaMek
 * RulesPilot.java:68 pilotHits). The result describes the last roll made. Edge
 * can replace a failed roll once per hit while points remain. Under the Core
 * rule it is one roll for all, or none yet.
 */
export function resolvePilotConsciousnessCheck(
  totalWounds: number,
  woundsInflicted: number,
  pilotAbilities: readonly string[] = [],
  roller?: D6Roller,
  pilotToughness = 0,
  edgeOptions: IPilotConsciousnessEdgeOptions = {},
): IPilotConsciousnessCheckResult {
  const { crew, ...ofOne } = edgeOptions;
  if (crew?.length) {
    return rollEachSeat(crew, totalWounds, ofOne, (seatWounds, options) =>
      resolvePilotConsciousnessCheck(
        seatWounds,
        woundsInflicted,
        pilotAbilities,
        roller,
        pilotToughness,
        options,
      ),
    );
  }
  // TWGameManager.java:19141-19152: only an active crew member rolls, and one
  // with an artificial pain shunt never does.
  const consciousnessCheckRequired =
    edgeOptions.pilotConscious !== false &&
    !hasSPA(pilotAbilities, 'artificial_pain_shunt') &&
    woundsInflicted > 0 &&
    totalWounds < PILOT_DEATH_WOUND_THRESHOLD &&
    edgeOptions.coreRoll !== 'owed';
  if (!consciousnessCheckRequired) {
    return { consciousnessCheckRequired };
  }

  let result: IPilotConsciousnessCheckResult = { consciousnessCheckRequired };
  for (
    let hit =
      edgeOptions.coreRoll === 'once'
        ? totalWounds
        : Math.max(1, totalWounds - woundsInflicted + 1);
    hit <= totalWounds;
    hit++
  ) {
    result = {
      // An Edge point spent on an earlier hit stays on the record.
      ...result,
      ...rollConsciousnessForHit(hit, pilotAbilities, roller, pilotToughness, {
        ...edgeOptions,
        edgePointsRemaining:
          result.edgePointsRemaining ?? edgeOptions.edgePointsRemaining,
      }),
    };
    if (!result.conscious) break;
  }
  return result;
}

/**
 * One check for each crew member awake, in seat order and by their own hits
 * (TWGameManager.java:19005-19067). Whoever reaches the sixth hit dies without
 * a roll.
 */
function rollEachSeat(
  crew: CrewRoster,
  totalWounds: number,
  options: IPilotConsciousnessEdgeOptions,
  check: (
    seatWounds: number,
    options: IPilotConsciousnessEdgeOptions,
  ) => IPilotConsciousnessCheckResult,
): IPilotConsciousnessCheckResult {
  let result: IPilotConsciousnessCheckResult = {
    consciousnessCheckRequired: false,
  };
  // Everybody is dead.
  if (totalWounds >= PILOT_DEATH_WOUND_THRESHOLD) return result;
  const awake = crew.filter(({ status }) => status === 'active');
  const knockedOutRoles: MechCrewRole[] = [];
  let dying = 0;
  for (const { role, extraHits = 0 } of awake) {
    const seatWounds = totalWounds + extraHits;
    if (seatWounds >= PILOT_DEATH_WOUND_THRESHOLD) dying += 1;
    const roll = check(seatWounds, {
      ...options,
      pilotConscious: true,
      edgePointsRemaining:
        result.edgePointsRemaining ?? options.edgePointsRemaining,
    });
    if (roll.conscious === false) knockedOutRoles.push(role);
    result = { ...result, ...roll };
  }
  const pilotExtraHits = crew.find(({ extraHits }) => extraHits)?.extraHits;
  return {
    ...result,
    ...(pilotExtraHits && { pilotExtraHits }),
    ...((result.consciousnessCheckRequired || dying > 0) && {
      conscious: knockedOutRoles.length + dying < awake.length,
      knockedOutRoles,
    }),
  };
}

function rollConsciousnessForHit(
  hit: number,
  pilotAbilities: readonly string[],
  roller: D6Roller | undefined,
  pilotToughness: number,
  edgeOptions: IPilotConsciousnessEdgeOptions,
): Omit<IPilotConsciousnessCheckResult, 'consciousnessCheckRequired'> {
  const consciousnessTarget = getConsciousnessTarget(
    hit,
    pilotAbilities,
    pilotToughness,
  );
  const consciousnessRoll = roll2d6(roller);
  const firstRollPassed = consciousnessRoll.total >= consciousnessTarget;
  const trigger = PILOT_KO_EDGE_TRIGGERS.find((id) =>
    pilotAbilities.includes(id),
  );
  if (!firstRollPassed && trigger) {
    const edgePointsRemaining = edgeOptions.edgePointsRemaining ?? 0;
    const edgeResolution = resolveEdgeBattleMechTrigger({
      trigger,
      edgeState:
        edgePointsRemaining > 0
          ? createEdgeState(edgePointsRemaining)
          : undefined,
      pilotAbilities,
      shouldTrigger: true,
      turn: edgeOptions.turn ?? 0,
      unitId: edgeOptions.unitId ?? 'unknown-unit',
      description: 'Pilot KO consciousness check reroll',
    });

    if (edgeResolution.used) {
      const reroll = roll2d6(roller);
      return {
        consciousnessRoll: reroll,
        consciousnessTarget,
        conscious: reroll.total >= consciousnessTarget,
        edgeReroll: true,
        edgeSuperseded: true,
        edgeTrigger: trigger,
        edgePointsRemaining: edgeResolution.edgePointsRemaining,
        supersededConsciousnessRoll: consciousnessRoll,
      };
    }
  }

  return { consciousnessRoll, consciousnessTarget, conscious: firstRollPassed };
}

export function resolvePilotWakeUpCheck(
  totalWounds: number,
  pilotConscious: boolean,
  pilotAbilities: readonly string[] = [],
  roller?: D6Roller,
): IPilotWakeUpCheckResult {
  const wakeUpCheckRequired =
    !pilotConscious &&
    totalWounds > 0 &&
    totalWounds < PILOT_DEATH_WOUND_THRESHOLD;
  if (!wakeUpCheckRequired) {
    return { wakeUpCheckRequired };
  }

  // Toughness does not help here (TWGameManager.java:19186-19206).
  const wakeUpTarget = getConsciousnessTarget(totalWounds, pilotAbilities, 0);
  const wakeUpRoll = roll2d6(roller);

  return {
    wakeUpCheckRequired,
    wakeUpRoll,
    wakeUpTarget,
    conscious: wakeUpRoll.total >= wakeUpTarget,
  };
}

/**
 * Apply pilot wounds and resolve the consciousness check.
 *
 * The optional `roller` threads a deterministic `D6Roller` through the
 * consciousness roll. It MUST be supplied by any caller running inside the
 * seeded simulation engine — omitting it falls back to `defaultD6Roller`
 * (`Math.random`), which makes two same-seed runs diverge whenever a head hit
 * triggers a consciousness check. When omitted (legacy production callsites)
 * behaviour is unchanged.
 */
export function applyPilotDamage(
  state: IUnitDamageState,
  wounds: number,
  source: PilotDamageSource,
  roller?: D6Roller,
): IPilotDamageResultWithState {
  const newPilotWounds = state.pilotWounds + wounds;
  const dead = newPilotWounds >= PILOT_DEATH_WOUND_THRESHOLD;

  const consciousnessCheck = resolvePilotConsciousnessCheck(
    newPilotWounds,
    wounds,
    state.pilotAbilities ?? [],
    roller,
    state.pilotToughness,
    {
      edgePointsRemaining: state.edgePointsRemaining,
      turn: state.turn,
      unitId: state.unitId,
      pilotConscious: state.pilotConscious,
      crew: crewRoster(state),
      coreRoll: state.coreRoll,
    },
  );
  let newPilotConscious = state.pilotConscious;
  let newDestroyed = state.destroyed;
  let newDestructionCause = state.destructionCause;

  if (consciousnessCheck.conscious === false) newPilotConscious = false;

  if (dead) {
    newPilotConscious = false;
    newDestroyed = true;
    newDestructionCause = 'pilot_death';
  }

  const newState: IUnitDamageState = {
    ...withCrewHit(state, newPilotWounds, consciousnessCheck.knockedOutRoles),
    pilotWounds: newPilotWounds,
    pilotConscious: newPilotConscious,
    edgePointsRemaining:
      consciousnessCheck.edgePointsRemaining ?? state.edgePointsRemaining,
    destroyed: newDestroyed,
    destructionCause: newDestructionCause,
  };

  return {
    state: newState,
    result: {
      source,
      woundsInflicted: wounds,
      totalWounds: newPilotWounds,
      consciousnessCheckRequired: consciousnessCheck.consciousnessCheckRequired,
      consciousnessRoll: consciousnessCheck.consciousnessRoll,
      consciousnessTarget: consciousnessCheck.consciousnessTarget,
      conscious: consciousnessCheck.conscious,
      knockedOutRoles: consciousnessCheck.knockedOutRoles,
      pilotExtraHits: consciousnessCheck.pilotExtraHits,
      edgeReroll: consciousnessCheck.edgeReroll,
      edgeSuperseded: consciousnessCheck.edgeSuperseded,
      edgeTrigger: consciousnessCheck.edgeTrigger,
      edgePointsRemaining: consciousnessCheck.edgePointsRemaining,
      supersededConsciousnessRoll:
        consciousnessCheck.supersededConsciousnessRoll,
      dead,
    },
  };
}
