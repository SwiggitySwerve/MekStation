import type { D6Roller } from '../hitLocation';
import type {
  CombatLocation,
  CriticalSlotManifest,
  IComponentDamageState,
  ICriticalHitApplicationResult,
  ICriticalResolutionResult,
  ICriticalRollOptions,
  ICriticalSlotEntry,
} from './types';

import { PILOT_DEATH_WOUND_THRESHOLD } from '../damage/constants';
import { criticalRollModifier } from './criticalRollModifier';
import { applyCriticalHitEffect } from './effects';
import {
  applyCriticalResultToState,
  createResolutionResult,
  createResolutionState,
  criticalHitLocation,
  getSlotsForLocation,
  type ICriticalResolutionState,
  isSlotIntact,
  markLocationSlotsDestroyed,
  markResolvedSlotDestroyed,
} from './resolverState';
import { rollCriticalHits, selectCriticalSlotWithEdge } from './selection';

type ResolveCriticalHitsArgs = [
  unitId: string,
  location: CombatLocation,
  manifest: CriticalSlotManifest,
  componentDamage: IComponentDamageState,
  diceRoller: D6Roller,
  forceCrits?: number,
  edgeOptions?: ICriticalRollOptions,
];

type ProcessTacArgs = [
  unitId: string,
  tacLocation: CombatLocation,
  manifest: CriticalSlotManifest,
  componentDamage: IComponentDamageState,
  diceRoller: D6Roller,
  edgeOptions?: ICriticalRollOptions,
];

interface ICriticalHitsResolutionInput {
  readonly unitId: string;
  readonly location: CombatLocation;
  readonly manifest: CriticalSlotManifest;
  readonly componentDamage: IComponentDamageState;
  readonly diceRoller: D6Roller;
  readonly forceCrits?: number;
  readonly edgeOptions: ICriticalRollOptions;
}

interface ICriticalHitDetermination {
  readonly critCount: number;
  readonly limbBlownOff: boolean;
  readonly headDestroyed: boolean;
}

export function resolveCriticalHits(
  ...args: ResolveCriticalHitsArgs
): ICriticalResolutionResult {
  const input = createCriticalHitsInput(args);
  const determination = determineCriticalHits(input);
  const state = createResolutionState(input);

  if (determination.limbBlownOff) {
    return resolveBlownOffLocation(input, state);
  }

  if (determination.headDestroyed) {
    return resolveDestroyedHead(input, state);
  }

  const location = criticalHitLocation(
    input.manifest,
    input.location,
    input.edgeOptions,
  );
  if (location)
    resolveSelectedCriticalHits(
      { ...input, location },
      state,
      determination.critCount,
    );
  return createResolutionResult(state, {
    locationBlownOff: false,
    headDestroyed: false,
  });
}

export function checkTACTrigger(
  hitLocationRoll: number,
  firingArc: 'front' | 'rear' | 'left' | 'right',
): CombatLocation | null {
  if (hitLocationRoll !== 2) return null;

  switch (firingArc) {
    case 'front':
    case 'rear':
      return 'center_torso';
    case 'left':
      return 'left_torso';
    case 'right':
      return 'right_torso';
  }
}

/**
 * Resolve a through-armor critical: the hit rolls 2d6 on the critical table
 * like any other, for none, one, two or three criticals (MegaMek
 * TWDamageManager.java:272-285 and TWGameManager.java:23251-23420). On a 12 a
 * limb or head is lost instead; `locationBlownOff` and `headDestroyed` say so.
 */
export function processTAC(...args: ProcessTacArgs): ICriticalResolutionResult {
  const [
    unitId,
    tacLocation,
    manifest,
    componentDamage,
    diceRoller,
    edgeOptions,
  ] = args;
  return resolveCriticalHits(
    unitId,
    tacLocation,
    manifest,
    componentDamage,
    diceRoller,
    undefined,
    edgeOptions,
  );
}

function createCriticalHitsInput(
  args: ResolveCriticalHitsArgs,
): ICriticalHitsResolutionInput {
  const [
    unitId,
    location,
    manifest,
    componentDamage,
    diceRoller,
    forceCrits,
    edgeOptions = { target: { armor: {} } },
  ] = args;

  return {
    unitId,
    location,
    manifest,
    componentDamage,
    diceRoller,
    forceCrits,
    edgeOptions,
  };
}

function determineCriticalHits(
  input: ICriticalHitsResolutionInput,
): ICriticalHitDetermination {
  if (input.forceCrits !== undefined) {
    return {
      critCount: input.forceCrits,
      limbBlownOff: false,
      headDestroyed: false,
    };
  }

  const {
    criticalHitModifier = 0,
    struckLocation = input.location,
    target,
  } = input.edgeOptions;
  const determination = rollCriticalHits(
    input.location,
    input.diceRoller,
    criticalHitModifier + criticalRollModifier(target, struckLocation),
    target.hasIndustrialStructure,
  );
  return { ...determination, critCount: determination.criticalHits };
}

function resolveBlownOffLocation(
  input: ICriticalHitsResolutionInput,
  state: ICriticalResolutionState,
): ICriticalResolutionResult {
  const slots = getSlotsForLocation(state.currentManifest, input.location);
  state.currentManifest = markLocationSlotsDestroyed(
    state.currentManifest,
    input.location,
  );

  for (const slot of slots.filter(isSlotIntact)) {
    const result = applyCriticalHitEffect(
      slot,
      input.unitId,
      input.location,
      state.currentDamage,
      {
        goneWithLimb: true,
        // The rules about a gun's first critical do not save one that is gone.
        ...(slot.componentType === 'actuator' && {
          optionalRules: input.edgeOptions.optionalRules,
        }),
      },
    );
    applyCriticalResultToState(state, result);
  }

  return createResolutionResult(state, {
    locationBlownOff: true,
    headDestroyed: false,
  });
}

function resolveDestroyedHead(
  input: ICriticalHitsResolutionInput,
  state: ICriticalResolutionState,
): ICriticalResolutionResult {
  state.allEvents.push(
    {
      type: 'pilot_hit',
      payload: {
        unitId: input.unitId,
        wounds: PILOT_DEATH_WOUND_THRESHOLD,
        totalWounds: PILOT_DEATH_WOUND_THRESHOLD,
        source: 'head_hit',
        consciousnessCheckRequired: false,
      },
    },
    {
      type: 'unit_destroyed',
      payload: {
        unitId: input.unitId,
        cause: 'pilot_death',
      },
    },
  );
  state.currentManifest = markLocationSlotsDestroyed(
    state.currentManifest,
    input.location,
  );
  state.unitDestroyed = true;
  state.destructionCause = 'pilot_death';

  return createResolutionResult(state, {
    locationBlownOff: false,
    headDestroyed: true,
  });
}

function resolveSelectedCriticalHits(
  input: ICriticalHitsResolutionInput,
  state: ICriticalResolutionState,
  initialCritCount: number,
): void {
  let critCount = initialCritCount;
  // One Edge reroll for a location's critical hits (TWGameManager.java:23468).
  let edgeUsed = false;
  for (let i = 0; i < critCount; i++) {
    const selection = selectCriticalSlotWithEdge(
      state.currentManifest,
      input.location,
      input.diceRoller,
      {
        ...input.edgeOptions,
        edgePointsRemaining: edgeUsed ? 0 : state.currentEdgePointsRemaining,
        unitId: input.unitId,
      },
    );
    if (!selection.slot) break;
    edgeUsed ||= selection.edgePointsRemaining !== undefined;

    const result = resolveSelectedCriticalSlot(
      input,
      state,
      selection.slot,
      selection.edgePointsRemaining,
    );
    if (result.secondaryCriticals !== undefined) {
      critCount += result.secondaryCriticals;
    }
  }
}

/**
 * A command console or QuadVee cockpit has a slot for each of its two crew in
 * the head, and a hit kills only that seat's occupant (MegaMek 48fcb2f64
 * TWGameManager.java:20991-21027, Mek.java:5888-5907). A torso-mounted
 * cockpit's two slots are one seat.
 */
function hasOtherCockpitSeat(
  manifest: CriticalSlotManifest,
  location: CombatLocation,
  hit: ICriticalSlotEntry,
  crewSeats: ICriticalRollOptions['crewSeats'],
): boolean {
  return (
    location === 'head' &&
    hit.componentType === 'cockpit' &&
    (manifest.head ?? [])
      .filter((slot) => slot.componentType === 'cockpit')
      .some(
        (slot, seat) =>
          slot.slotIndex !== hit.slotIndex &&
          !slot.destroyed &&
          crewSeats?.[seat] !== 'dead',
      )
  );
}

function resolveSelectedCriticalSlot(
  input: ICriticalHitsResolutionInput,
  state: ICriticalResolutionState,
  slot: ICriticalSlotEntry,
  edgePointsAfterSelection: number | undefined,
): ICriticalHitApplicationResult {
  if (edgePointsAfterSelection !== undefined) {
    state.currentEdgePointsRemaining = edgePointsAfterSelection;
  }

  const result = applyCriticalHitEffect(
    slot,
    input.unitId,
    input.location,
    state.currentDamage,
    {
      ...input.edgeOptions,
      secondSeatAlive: hasOtherCockpitSeat(
        state.currentManifest,
        input.location,
        slot,
        input.edgeOptions.crewSeats,
      ),
    },
  );
  state.currentManifest = markResolvedSlotDestroyed(
    state.currentManifest,
    input.location,
    slot,
    result,
  );
  applyCriticalResultToState(state, result, edgePointsAfterSelection);
  return result;
}
