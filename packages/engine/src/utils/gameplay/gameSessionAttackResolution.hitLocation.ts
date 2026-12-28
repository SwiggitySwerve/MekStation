import type {
  IAttackDeclaredPayload,
  IAttackResolvedPayload,
  IGameSession,
  IHitLocationResult,
  IToHitModifier,
  IWeaponAttackData,
} from '@/types/gameplay';

import {
  HISTORICAL_RANGED_RULES,
  type RangedRules,
} from '@/types/gameplay/HouseRules';

import { isPopUpMineLauncher, popUpMineMekHit } from './battlearmor/popUpMines';
import { type D6Roller, type DiceRoller } from './diceTypes';
import { type calculateFiringArc } from './firingArc';
import {
  determineCalledHitLocation,
  determineHitLocationFromRoll,
  type IHitLocationOptions,
} from './hitLocation';
import { isLegLocation } from './legLocations';
import { resolveTargetCoverOptions } from './terrainCover';

interface IResolveBattleMechHitLocationInput {
  readonly session: IGameSession;
  readonly payload: IAttackDeclaredPayload;
  readonly targetId: string;
  readonly weaponData: IWeaponAttackData;
  readonly firingArc: ReturnType<typeof calculateFiringArc>;
  readonly targetState: IGameSession['currentState']['units'][string];
  readonly turn: number;
  readonly diceRoller: DiceRoller;
  readonly criticalD6Roller?: D6Roller;
}

interface IBattleMechHitLocationOutcome {
  readonly hitLocationResult: IHitLocationResult;
  readonly absorbedByPartialCover: boolean;
}

const PARTIAL_COVER_MODIFIER_NAME = /^partial[\s_-]+cover$/i;
const HULL_DOWN_MODIFIER_NAME = /^hull[\s_-]+down$/i;

/**
 * Target eligibility for Mek partial-cover leg absorption and Mek hull-down
 * hit-location handling.
 *
 * Pinned MegaMek (`48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `PartialCover.java:59-64,83-93` (`canReceive`: `target instanceof Mek`,
 *   partial cover requires standing `target.height() > 0`)
 * - `Mek.java:2161-2164` (`isProne() ? 0 : ...`)
 */
function isEligibleForMekCoverHitLocation(
  session: IGameSession,
  targetId: string,
  targetState: IGameSession['currentState']['units'][string],
): boolean {
  const unitType =
    targetState.unitType ??
    session.units.find((unit) => unit.id === targetId)?.unitType;
  return resolveTargetCoverOptions({ ...targetState, unitType }).eligible;
}

/**
 * Derive whether partial cover applied to this attack strictly from its
 * recorded `AttackDeclared` modifiers (authoritative attack facts — never
 * re-derived or invented from terrain at resolution time).
 *
 * By default `resolveTargetCoverDefenseModifiers` records `Hull-Down` (+2), not
 * `Partial Cover` (+1), for a covered hull-down 'Mech, which still absorbs leg
 * hits. Stacked house rules record both; uncovered hull-down records neither.
 */
function hasRecordedTargetPartialCover(
  modifiers: readonly IToHitModifier[],
  targetHullDown: boolean,
): boolean {
  let hasPartialCover = false;
  let hasHullDownCover = false;

  for (const modifier of modifiers) {
    if (modifier.source !== 'terrain' || modifier.value <= 0) {
      continue;
    }
    const name = modifier.name.trim();
    if (PARTIAL_COVER_MODIFIER_NAME.test(name)) {
      hasPartialCover = true;
    } else if (HULL_DOWN_MODIFIER_NAME.test(name)) {
      hasHullDownCover = true;
    }
  }

  return hasPartialCover || (targetHullDown && hasHullDownCover);
}

/**
 * Resolve BattleMech weapon hit location through the shared `hitLocation`
 * owner (`determineHitLocationFromRoll` + `isLegLocation`), in the order the
 * runner's ordinary shot takes (`determineHitLocation`, `resolveCoveredHit`):
 * 1. Front-arc hull-down leg rolls redirect to `center_torso` inside
 *    `determineHitLocationFromRoll` (before tripod leg selection and cover).
 * 2. Remaining leg rolls against an eligible target with recorded partial
 *    cover are absorbed by cover and resolve as misses (`WeaponHandler.java:1682-1692`,
 *    `Mek.java:4781-4821`).
 */
export function resolveBattleMechHitLocation(
  input: IResolveBattleMechHitLocationInput,
): IBattleMechHitLocationOutcome {
  const struck = struckMekLocation(input);
  // The water covers the legs of any other shot, and the rest of this one.
  return input.weaponData.onlyLegs
    ? {
        ...struck,
        absorbedByPartialCover: !isLegLocation(
          struck.hitLocationResult.location,
          input.targetState,
        ),
      }
    : struck;
}

function struckMekLocation(
  input: IResolveBattleMechHitLocationInput,
): IBattleMechHitLocationOutcome {
  const { weaponId, weaponName } = input.weaponData;
  // A mine goes off under the center torso, whatever covers the target.
  if (isPopUpMineLauncher(weaponId, weaponName))
    return {
      hitLocationResult: popUpMineMekHit(input.firingArc),
      absorbedByPartialCover: false,
    };
  const { targetState } = input;
  const edge = {
    edgePointsRemaining: targetState.edgePointsRemaining,
    pilotAbilities: targetState.abilities ?? [],
    turn: input.turn,
    unitId: input.targetId,
  };
  // The native die when one is given, else the first die of a pair.
  const criticalD6 =
    input.criticalD6Roller ?? (() => input.diceRoller().dice[0] ?? 1);
  const called = input.weaponData.calledShotDirection;
  if (called === 'high' || called === 'low') {
    // Neither table strikes what partial cover hides.
    return {
      hitLocationResult: determineCalledHitLocation(
        called,
        input.firingArc,
        criticalD6,
        { isTripod: targetState.isTripod, edge },
      ),
      absorbedByPartialCover: false,
    };
  }
  return resolveRecordedMekHit({
    rules: input.session.currentState.rangedRules,
    eligible: isEligibleForMekCoverHitLocation(
      input.session,
      input.targetId,
      input.targetState,
    ),
    hullDown: input.targetState.hullDown === true,
    isQuad: input.targetState.isQuad,
    modifiers: input.weaponData.modifiers ?? input.payload.modifiers ?? [],
    firingArc: input.firingArc,
    diceRoller: input.diceRoller,
    options: {
      isTripod: targetState.isTripod,
      tripodLegRoll: criticalD6,
      edge: { ...edge, reroll: input.diceRoller },
      ...(input.weaponData.aimedLocation && {
        aimed: {
          location: input.weaponData.aimedLocation,
          roll: input.diceRoller,
        },
      }),
    },
  });
}

/** The same recorded conditions apply to live play and archive comparisons.
 * d5b4184e848829c6f087996691178522d7d90f72
 * gameSessionAttackResolution.hit.ts:116-137 neither redirected the
 * session's front leg roll nor absorbed a leg hit behind cover. */
export function resolveRecordedMekHit(input: {
  readonly rules?: RangedRules;
  readonly eligible: boolean;
  readonly hullDown: boolean;
  /** Cover hides a quad's front legs too (QuadMek.java:622-655). */
  readonly isQuad?: boolean;
  readonly modifiers: readonly IToHitModifier[];
  readonly firingArc: IResolveBattleMechHitLocationInput['firingArc'];
  readonly diceRoller: DiceRoller;
  readonly options?: Omit<IHitLocationOptions, 'hullDown'>;
}): IBattleMechHitLocationOutcome {
  const mekCoverEligible =
    input.rules !== HISTORICAL_RANGED_RULES && input.eligible;
  const hullDown = mekCoverEligible && input.hullDown;
  const effectivePartialCover =
    mekCoverEligible &&
    hasRecordedTargetPartialCover(input.modifiers, hullDown);
  const hitLocationResult = determineHitLocationFromRoll(
    input.firingArc,
    input.diceRoller(),
    { ...input.options, hullDown },
  );
  return {
    hitLocationResult,
    absorbedByPartialCover:
      effectivePartialCover && isLegLocation(hitLocationResult.location, input),
  };
}

export function buildAttackResolvedEdgePayload(
  hitLocationResult: IHitLocationResult,
): Pick<
  IAttackResolvedPayload,
  | 'edgeReroll'
  | 'edgeSuperseded'
  | 'edgeTrigger'
  | 'edgePointsRemaining'
  | 'edgeSupersededLocation'
  | 'edgeSupersededRoll'
> {
  return {
    edgeReroll: hitLocationResult.edgeReroll,
    edgeSuperseded: hitLocationResult.edgeSuperseded,
    edgeTrigger: hitLocationResult.edgeTrigger,
    edgePointsRemaining: hitLocationResult.edgePointsRemaining,
    edgeSupersededLocation: hitLocationResult.supersededLocation,
    edgeSupersededRoll: hitLocationResult.supersededRoll?.total,
  };
}
