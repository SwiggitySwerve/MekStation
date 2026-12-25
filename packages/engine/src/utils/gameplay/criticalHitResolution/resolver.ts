import type { ArmorTypeEnum } from '@/types/construction/ArmorType';

import type { D6Roller } from '../hitLocation';
import type {
  CombatLocation,
  CriticalSlotManifest,
  IComponentDamageState,
  ICriticalEdgeOptions,
  ICriticalHitApplicationResult,
  ICriticalResolutionResult,
  ICriticalSlotEntry,
} from './types';

import { PILOT_DEATH_WOUND_THRESHOLD } from '../damage/constants';
import { applyCriticalHitEffect } from './effects';
import {
  applyCriticalResultToState,
  createResolutionResult,
  createResolutionState,
  getSlotsForLocation,
  type ICriticalResolutionState,
  isSlotCriticalEffectCandidate,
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
  /** Not read: armor acts on the damage and the roll modifier (damage/specialArmor.ts). */
  armorType?: ArmorTypeEnum,
  edgeOptions?: ICriticalEdgeOptions,
];

type ProcessTacArgs = [
  unitId: string,
  tacLocation: CombatLocation,
  manifest: CriticalSlotManifest,
  componentDamage: IComponentDamageState,
  diceRoller: D6Roller,
  /** Not read, as in `ResolveCriticalHitsArgs`. */
  armorType?: ArmorTypeEnum,
  edgeOptions?: ICriticalEdgeOptions,
];

interface ICriticalHitsResolutionInput {
  readonly unitId: string;
  readonly location: CombatLocation;
  readonly manifest: CriticalSlotManifest;
  readonly componentDamage: IComponentDamageState;
  readonly diceRoller: D6Roller;
  readonly forceCrits?: number;
  readonly edgeOptions: ICriticalEdgeOptions;
}

interface ITacResolutionInput {
  readonly unitId: string;
  readonly tacLocation: CombatLocation;
  readonly manifest: CriticalSlotManifest;
  readonly componentDamage: IComponentDamageState;
  readonly diceRoller: D6Roller;
  readonly edgeOptions: ICriticalEdgeOptions;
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

  resolveSelectedCriticalHits(input, state, determination.critCount);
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
  const input = createTacInput(args);
  return resolveCriticalHits(
    input.unitId,
    input.tacLocation,
    input.manifest,
    input.componentDamage,
    input.diceRoller,
    undefined,
    undefined,
    input.edgeOptions,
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
    ,
    edgeOptions = {},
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

function createTacInput(args: ProcessTacArgs): ITacResolutionInput {
  const [
    unitId,
    tacLocation,
    manifest,
    componentDamage,
    diceRoller,
    ,
    edgeOptions = {},
  ] = args;

  return {
    unitId,
    tacLocation,
    manifest,
    componentDamage,
    diceRoller,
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

  const determination = rollCriticalHits(
    input.location,
    input.diceRoller,
    input.edgeOptions.criticalHitModifier,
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

  for (const slot of slots.filter(isSlotCriticalEffectCandidate)) {
    const result = applyCriticalHitEffect(
      slot,
      input.unitId,
      input.location,
      state.currentDamage,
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
): boolean {
  return (
    location === 'head' &&
    hit.componentType === 'cockpit' &&
    (manifest.head ?? []).some(
      (slot) =>
        slot.componentType === 'cockpit' &&
        slot.slotIndex !== hit.slotIndex &&
        !slot.destroyed,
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
