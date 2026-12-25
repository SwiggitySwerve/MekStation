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
import { checkUnitDestruction } from './destruction';
import { loseSideTorsoEngineSlots } from './engineLoss';
import { criticalRollTargetOf } from './helpers';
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
  /** The hit's locations, with those a critical took off marked lost. */
  readonly locationDamages: readonly CriticalLocationDamage[];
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
  const landed: CriticalLocationDamage[] = [];

  if (!rollCriticalHits) {
    return {
      state: currentState,
      criticalHits,
      criticalEvents,
      locationDamages,
      manifest: runningManifest,
      componentDamage: runningComponentDamage,
    };
  }

  for (const locDamage of locationDamages) {
    const outcome = shouldRollCriticalHitForLocation(locDamage)
      ? resolveCriticalHitOutcomeForLocation({
          ctx,
          currentState,
          initialState,
          locDamage,
          roller,
          runningComponentDamage,
          runningManifest,
        })
      : undefined;
    const takenOff =
      outcome?.locationBlownOff || outcome?.headDestroyed
        ? takeOffLocation(currentState, locDamage)
        : undefined;
    landed.push(takenOff?.hit ?? locDamage);
    if (!outcome) {
      continue;
    }
    currentState = takenOff?.state ?? currentState;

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
    locationDamages: landed,
    manifest: runningManifest,
    componentDamage: runningComponentDamage,
  };
}

/**
 * A limb or head that a critical takes off, whatever armor and structure it had
 * left (TWGameManager.java:23343-23412): the unit without it, and the hit as
 * the one that destroyed it.
 */
export function takeOffLocation(
  state: IUnitDamageState,
  hit: CriticalLocationDamage,
): { readonly state: IUnitDamageState; readonly hit: CriticalLocationDamage } {
  const { location } = hit;
  return {
    state: {
      ...state,
      armor: { ...state.armor, [location]: 0 },
      structure: { ...state.structure, [location]: 0 },
      destroyedLocations: state.destroyedLocations.includes(location)
        ? state.destroyedLocations
        : [...state.destroyedLocations, location],
    },
    hit: { ...hit, armorRemaining: 0, structureRemaining: 0, destroyed: true },
  };
}

function shouldRollCriticalHitForLocation(
  locDamage: CriticalLocationDamage,
): boolean {
  return locDamage.structureDamage > 0 && !locDamage.destroyed;
}

function resolveCriticalHitOutcomeForLocation(options: {
  readonly ctx: IUnitDamageState['criticalContext'];
  readonly currentState: IUnitDamageState;
  readonly initialState: IUnitDamageState;
  readonly locDamage: CriticalLocationDamage;
  readonly roller?: D6Roller;
  readonly runningComponentDamage?: IComponentDamageState;
  readonly runningManifest?: CriticalSlotManifest;
}): CriticalHitResolutionOutcome | undefined {
  const {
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
    undefined,
    {
      pilotAbilities: initialState.pilotAbilities ?? [],
      edgePointsRemaining: currentState.edgePointsRemaining,
      armor: currentState.armor,
      destroyedLocations: currentState.destroyedLocations,
      lostThisPhase: ctx.lostThisPhase,
      turn: initialState.turn,
      unitId: initialState.unitId,
      criticalHitModifier: ctx.criticalHitModifier,
      target: criticalRollTargetOf(currentState),
      optionalRules: ctx.optionalRules,
      gyroType: ctx.gyroType,
      crewSeats: currentState.crewSeats,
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
  struck: CombatLocation,
  outcome: CriticalHitResolutionOutcome,
): ICriticalHitResult[] {
  // The hits may have passed inward to another location.
  const landed = outcome.events.find(
    (event) => event.type === 'critical_hit_resolved',
  )?.payload.location as CombatLocation | undefined;
  return outcome.hits.map((hit) => ({
    location: landed ?? struck,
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
    state: {
      ...stateAfterDestruction,
      destroyed: true,
      destructionCause: eventCause,
    },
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
      locationDamages: [...criticalDamage.locationDamages],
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
    manifest: criticalDamage.manifest,
  };
}
