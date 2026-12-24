import type { IComponentDamageState } from '@/types/gameplay/GameSessionInterfaces';

import {
  type CombatLocation,
  CriticalSeverity,
  type ICriticalHitResult,
  type IPilotDamageResult,
} from '@/types/gameplay';

import type {
  CriticalHitEvent,
  CriticalSlotManifest,
} from '../criticalHitResolution/types';
import type { D6Roller } from '../diceTypes';
import type {
  IPilotDamageResultWithState,
  IResolveDamageResult,
  IUnitDamageState,
} from './types';

import { resolveCriticalHits } from '../criticalHitResolution';
import { ENGINE_DESTRUCTION_THRESHOLD } from '../criticalHitResolution/constants';
import { isHeadHit } from '../hitLocation';
import { checkCriticalHitTrigger, getCriticalHitCount } from './critical';
import { checkUnitDestruction } from './destruction';
import { loseSideTorsoEngineSlots } from './engineLoss';
import { resolveNeuralFeedback } from './neuralFeedback';
import { applyPilotDamage } from './pilot';
import { armorNegatedHit } from './specialArmor';
import { breakSpikes } from './spikeBreakage';

/** TWDamageManager.java:1229-1230: either stops a head hit's pilot wound. */
const DERMAL_ARMOR_PILOT_ABILITY_IDS = ['dermal_armor', 'dermal_camo_armor'];

function hasDermalArmorHeadHitProtection(state: IUnitDamageState): boolean {
  return DERMAL_ARMOR_PILOT_ABILITY_IDS.some(
    (id) => state.pilotAbilities?.includes(id) ?? false,
  );
}

type CriticalLocationDamage =
  IResolveDamageResult['result']['locationDamages'][number];
type CriticalHitResolutionOutcome = ReturnType<typeof resolveCriticalHits>;

interface CriticalDamageResolution {
  readonly state: IUnitDamageState;
  readonly criticalHits: readonly ICriticalHitResult[];
  readonly criticalEvents: readonly CriticalHitEvent[];
  readonly criticalTriggers: readonly {
    location: CombatLocation;
    count: number;
  }[];
  readonly manifest?: CriticalSlotManifest;
  readonly componentDamage?: IComponentDamageState;
}

interface DamageDestructionResolution {
  readonly state: IUnitDamageState;
  readonly destroyed: boolean;
  readonly cause?: IUnitDamageState['destructionCause'];
}

function applyHeadHitPilotDamageIfNeeded(options: {
  readonly applyHeadPilotDamage: boolean;
  readonly initialState: IUnitDamageState;
  readonly location: CombatLocation;
  readonly originalDamage: number;
  readonly negatedByArmor: boolean;
  readonly roller?: D6Roller;
  readonly state: IUnitDamageState;
}): IPilotDamageResultWithState | undefined {
  const {
    applyHeadPilotDamage,
    initialState,
    location,
    originalDamage,
    roller,
    state,
  } = options;
  if (
    !applyHeadPilotDamage ||
    !isHeadHit(location) ||
    options.negatedByArmor ||
    originalDamage <= 0 ||
    hasDermalArmorHeadHitProtection(initialState)
  ) {
    return undefined;
  }

  return applyPilotDamage(state, 1, 'head_hit', roller);
}

function resolveCriticalDamage(options: {
  readonly initialState: IUnitDamageState;
  readonly state: IUnitDamageState;
  readonly locationDamages: IResolveDamageResult['result']['locationDamages'];
  readonly roller?: D6Roller;
  readonly rollCriticalHits: boolean;
}): CriticalDamageResolution {
  const { initialState, locationDamages, roller, rollCriticalHits } = options;
  const ctx = initialState.criticalContext;
  let currentState = options.state;
  // The slots go with the location before anything rolls for a critical.
  const engineLoss = ctx && loseSideTorsoEngineSlots(ctx, locationDamages);
  let runningManifest: CriticalSlotManifest | undefined = engineLoss?.manifest;
  let runningComponentDamage: IComponentDamageState | undefined =
    engineLoss?.componentDamage;
  const criticalEvents: CriticalHitEvent[] = [...(engineLoss?.events ?? [])];
  // Spikes roll to break before the location's criticals, whether or not
  // those are rolled here (TWDamageManager.java:3143-3146).
  const spikes =
    ctx &&
    roller &&
    breakSpikes(
      ctx.unitId,
      runningManifest ?? ctx.manifest,
      locationDamages,
      roller,
    );
  if (spikes) {
    runningManifest = spikes.manifest;
    criticalEvents.push(...spikes.events);
  }
  const criticalHits: ICriticalHitResult[] = [];
  const criticalTriggers: { location: CombatLocation; count: number }[] = [];

  if (!rollCriticalHits) {
    return {
      state: currentState,
      criticalHits,
      criticalEvents,
      criticalTriggers,
      manifest: runningManifest,
      componentDamage: runningComponentDamage,
    };
  }

  for (const locDamage of locationDamages) {
    if (!shouldRollCriticalHitForLocation(locDamage)) {
      continue;
    }

    const trigger = checkCriticalHitTrigger(
      locDamage.structureDamage,
      roller,
      ctx?.criticalHitModifier,
    );
    if (!trigger.triggered) {
      continue;
    }

    const count = getCriticalHitCount(
      trigger.roll.total + (ctx?.criticalHitModifier ?? 0),
    );
    criticalTriggers.push({ location: locDamage.location, count });

    const outcome = resolveCriticalHitOutcomeForLocation({
      count,
      ctx,
      currentState,
      initialState,
      locDamage,
      roller,
      runningComponentDamage,
      runningManifest,
    });
    if (!outcome) {
      continue;
    }

    runningManifest = outcome.updatedManifest;
    runningComponentDamage = outcome.updatedComponentDamage;
    currentState = applyCriticalHitEdgePointChange(
      currentState,
      outcome.edgePointsRemaining,
    );
    criticalEvents.push(...outcome.events);
    criticalHits.push(...mapCriticalHitResults(locDamage.location, outcome));
  }

  return {
    state: currentState,
    criticalHits,
    criticalEvents,
    criticalTriggers,
    manifest: runningManifest,
    componentDamage: runningComponentDamage,
  };
}

function shouldRollCriticalHitForLocation(
  locDamage: CriticalLocationDamage,
): boolean {
  return locDamage.structureDamage > 0 && !locDamage.destroyed;
}

function resolveCriticalHitOutcomeForLocation(options: {
  readonly count: number;
  readonly ctx: IUnitDamageState['criticalContext'];
  readonly currentState: IUnitDamageState;
  readonly initialState: IUnitDamageState;
  readonly locDamage: CriticalLocationDamage;
  readonly roller?: D6Roller;
  readonly runningComponentDamage?: IComponentDamageState;
  readonly runningManifest?: CriticalSlotManifest;
}): CriticalHitResolutionOutcome | undefined {
  const {
    count,
    ctx,
    currentState,
    initialState,
    locDamage,
    roller,
    runningComponentDamage,
    runningManifest,
  } = options;
  if (
    !ctx ||
    runningManifest === undefined ||
    runningComponentDamage === undefined ||
    roller === undefined
  ) {
    return undefined;
  }

  return resolveCriticalHits(
    ctx.unitId,
    locDamage.location,
    runningManifest,
    runningComponentDamage,
    roller,
    count,
    undefined,
    {
      pilotAbilities: initialState.pilotAbilities ?? [],
      edgePointsRemaining: currentState.edgePointsRemaining,
      turn: initialState.turn,
      unitId: initialState.unitId,
      criticalHitModifier: ctx.criticalHitModifier,
      optionalRules: ctx.optionalRules,
    },
  );
}

function applyCriticalHitEdgePointChange(
  currentState: IUnitDamageState,
  edgePointsRemaining: number | undefined,
): IUnitDamageState {
  if (edgePointsRemaining === undefined) {
    return currentState;
  }
  return {
    ...currentState,
    edgePointsRemaining,
  };
}

function mapCriticalHitResults(
  location: CombatLocation,
  outcome: CriticalHitResolutionOutcome,
): ICriticalHitResult[] {
  return outcome.hits.map((hit) => ({
    location,
    severity: outcome.locationBlownOff
      ? CriticalSeverity.LimbBlownOff
      : CriticalSeverity.Standard,
    slotRoll: {
      dice: [0, 0],
      total: 0,
      isSnakeEyes: false,
      isBoxcars: false,
    },
    slot: {
      slotIndex: hit.slot.slotIndex,
      equipment: hit.slot.componentName,
      destroyed: hit.slotDestroyed !== false,
    },
    effect: hit.effect,
  }));
}

function resolveDamageDestruction(
  state: IUnitDamageState,
  { componentDamage, criticalEvents }: CriticalDamageResolution,
): DamageDestructionResolution {
  const {
    state: stateAfterDestruction,
    destroyed,
    cause,
  } = checkUnitDestruction(state);
  if (destroyed) {
    return { state: stateAfterDestruction, destroyed, cause };
  }

  // The third engine slot is fatal however it was lost: to a critical hit or
  // with a side torso (TWDamageManager.java:1252-1264).
  const eventCause =
    findCriticalEventDestructionCause(criticalEvents) ??
    (componentDamage &&
    componentDamage.engineHits >= ENGINE_DESTRUCTION_THRESHOLD
      ? 'engine_destroyed'
      : undefined);
  if (!eventCause) {
    return { state: stateAfterDestruction, destroyed, cause };
  }

  return {
    state:
      stateAfterDestruction.destroyed === false
        ? {
            ...stateAfterDestruction,
            destroyed: true,
            destructionCause: eventCause,
          }
        : stateAfterDestruction,
    destroyed: true,
    cause: eventCause,
  };
}

function findCriticalEventDestructionCause(
  criticalEvents: readonly CriticalHitEvent[],
): IUnitDamageState['destructionCause'] | undefined {
  return criticalEvents.find((event) => event.type === 'unit_destroyed')
    ?.payload.cause;
}

export function finalizeDamageResolution(options: {
  readonly initialState: IUnitDamageState;
  readonly stateAfterDamage: IUnitDamageState;
  readonly location: CombatLocation;
  readonly originalDamage: number;
  readonly locationDamages: IResolveDamageResult['result']['locationDamages'];
  readonly roller?: D6Roller;
  readonly applyHeadPilotDamage: boolean;
  readonly rollCriticalHits: boolean;
}): IResolveDamageResult {
  const {
    applyHeadPilotDamage,
    initialState,
    location,
    locationDamages,
    originalDamage,
    roller,
    rollCriticalHits,
    stateAfterDamage,
  } = options;
  let currentState = stateAfterDamage;

  let pilotDamage: IPilotDamageResult | undefined;
  const headHitPilotDamage = applyHeadHitPilotDamageIfNeeded({
    applyHeadPilotDamage,
    initialState,
    location,
    originalDamage,
    negatedByArmor: armorNegatedHit(locationDamages[0]),
    roller,
    state: currentState,
  });
  if (headHitPilotDamage) {
    currentState = headHitPilotDamage.state;
    pilotDamage = headHitPilotDamage.result;
  }

  const criticalDamage = resolveCriticalDamage({
    initialState,
    state: currentState,
    locationDamages,
    roller,
    rollCriticalHits,
  });
  currentState = criticalDamage.state;

  const feedback = resolveNeuralFeedback({
    state: currentState,
    locationDamages,
    // Engine slots lost with a side torso are no critical hit on their own.
    criticalEvents: criticalDamage.criticalHits.length
      ? criticalDamage.criticalEvents
      : [],
    roller,
  });
  currentState = feedback.state;

  const destruction = resolveDamageDestruction(currentState, criticalDamage);

  return {
    state: destruction.state,
    result: {
      locationDamages,
      criticalHits: [...criticalDamage.criticalHits],
      pilotDamage,
      unitDestroyed: destruction.destroyed,
      destructionCause: destruction.cause,
    },
    neuralFeedbackPilotDamage: feedback.vdni,
    eiFeedbackPilotDamage: feedback.ei,
    componentDamage: criticalDamage.componentDamage,
    criticalEvents:
      criticalDamage.criticalEvents.length > 0
        ? [...criticalDamage.criticalEvents]
        : undefined,
    criticalTriggers:
      criticalDamage.criticalTriggers.length > 0
        ? [...criticalDamage.criticalTriggers]
        : undefined,
    manifest: criticalDamage.manifest,
  };
}
