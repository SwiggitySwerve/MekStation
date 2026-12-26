import type { IIndirectFireResolution } from '@/types/gameplay/IndirectFireInterfaces';

import {
  RangeBracket,
  type IToHitModifier,
  type IWeaponAttack,
} from '@/types/gameplay';
import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';
import { itemAt } from '@/utils/indexed';

import type {
  IAttackParticipants,
  IDeclareAttackContext,
  IDeclaredAttackToHit,
} from './gameSessionCore.attack.types';

import { flightAttackModifier } from './aerospace/flightAttack';
import {
  buildSecondaryTargetState,
  fireTargetsThisTurn,
} from './attackTargets';
import { hydrateC3NetworkStateFromGameState } from './c3Network';
import { airborneTerrainFeaturesFromSession } from './combatAirborneTerrain';
import { buildC3TargetingOptions } from './combatProjection.conditions';
import { boardNarcPodModifiers, paysForSpotting } from './designatorMarkers';
import { isTagShot } from './gameSessionAttackResolution.designators';
import { isGroundToGroundGameAttack } from './groundToGround';
import { directMortarModifiers } from './indirectFire';
import { loadedSemiGuided } from './indirectFireSemiGuided';
import {
  strictestApplicableMinimumRange,
  getWeaponRangeBracket,
  weaponRangeProfile,
} from './range';
import { recordedFiringFacts } from './recordedFiringFacts';
import { terrainFeaturesAt } from './sessionTerrain';
import { unitAbilityIds } from './spaModifiers/canonicalize';
import { isSemiGuidedLRM } from './specialWeaponMechanics';
import {
  buildWeaponAttackAttackerToHitState,
  buildWeaponAttackTargetToHitState,
  combineAttackModifiers,
} from './toHit';
import { modifiersEqual, rangedTargetNumber } from './toHit/aggregation';
import { calculateVolleyToHit } from './toHit/c3';
import { calculateEnhancedImagingTerrainModifier } from './toHit/environmentModifiers';
import { probeRelief } from './toHit/probeRelief';
import { applySemiGuidedTag } from './toHit/semiGuidedTagModifiers';
import { sessionCombatState } from './unitRosterTypes';

function buildSemiGuidedTagContext(
  context: IDeclareAttackContext,
  participants: IAttackParticipants,
  primaryWeapon: IWeaponAttack | undefined,
  indirectFireResolution: IIndirectFireResolution | undefined,
) {
  if (!primaryWeapon) return undefined;
  return {
    isSemiGuided:
      isSemiGuidedLRM(primaryWeapon.ammoType ?? '') ||
      loadedSemiGuided(usableAmmo(participants.attackerUnit), {
        id: primaryWeapon.weaponId,
        name: primaryWeapon.weaponName,
      }),
    targetTagDesignated: participants.targetUnit.tagDesignated,
    isIndirectFire:
      indirectFireResolution?.permitted === true &&
      indirectFireResolution.isIndirect,
    indirectFirePenalty: indirectFireResolution?.toHitPenalty ?? 0,
    isBlindLob: indirectFireResolution?.basis === 'blind',
  };
}

function buildBaseToHit(
  context: IDeclareAttackContext,
  participants: IAttackParticipants,
  indirectFireResolution: IIndirectFireResolution | undefined,
) {
  const primaryWeapon = context.weapons[0];
  const flightModifier = flightAttackModifier(
    participants.attackerUnit,
    participants.targetUnit,
    primaryWeapon?.weaponName,
  );
  const baseAttackerToHitState = buildWeaponAttackAttackerToHitState(
    participants.attackerUnit,
    participants.attackerUnit.gunnery ?? participants.attacker.gunnery,
    primaryWeapon
      ? {
          id: primaryWeapon.weaponId,
          name: primaryWeapon.weaponName,
          category: primaryWeapon.category,
          location: primaryWeapon.location,
          mode: primaryWeapon.mode,
          aimedLocation: primaryWeapon.aimedLocation,
        }
      : undefined,
    context.targetId,
    // TAG fires in a phase of its own, so it is no secondary target.
    primaryWeapon && isTagShot(primaryWeapon.weaponId, primaryWeapon.weaponName)
      ? undefined
      : buildSecondaryTargetState(
          context.session.currentState,
          context.attackerId,
          context.targetId,
          fireTargetsThisTurn(
            context.session,
            context.attackerId,
            context.volleyTargetIds,
          ),
        ),
    {
      volley: context.weapons,
      firingFacts:
        participants.attackerUnit.combatState?.kind === 'vehicle' ||
        participants.attacker.infantryInit
          ? recordedFiringFacts(
              context.session.currentState,
              context.session.events,
              [participants.attacker],
            )?.[context.attackerId]
          : undefined,
      terrainFeatures: airborneTerrainFeaturesFromSession(
        context.session,
        participants.attackerUnit.position,
      ),
      calledShot: context.weapons.some((weapon) => weapon.calledShot === true),
      teammateCalledShot: context.weapons.some(
        (weapon) => weapon.teammateCalledShot === true,
      ),
    },
  );
  const shotModifiers = [
    ...(flightModifier ? [flightModifier] : []),
    ...directMortarModifiers(
      primaryWeapon && {
        id: primaryWeapon.weaponId,
        name: primaryWeapon.weaponName,
      },
      indirectFireResolution?.permitted === true &&
        indirectFireResolution.isIndirect,
    ),
    ...(primaryWeapon
      ? boardNarcPodModifiers(
          context.session.currentState.units,
          context.attackerId,
          context.targetId,
          { id: primaryWeapon.weaponId, name: primaryWeapon.weaponName },
          {
            isIndirect:
              indirectFireResolution?.permitted === true &&
              indirectFireResolution.isIndirect,
            optionalRules: context.session.config.optionalRules,
          },
        )
      : []),
  ];
  const attackerToHitState = {
    ...baseAttackerToHitState,
    // A TAG anywhere in the volley, not only as its first weapon.
    isSpotting: paysForSpotting(
      participants.attackerUnit,
      context.weapons.map((w) => ({ id: w.weaponId, name: w.weaponName })),
    ),
    damageModifiers: combineAttackModifiers(
      baseAttackerToHitState.damageModifiers,
      shotModifiers,
    ),
  };
  const targetTerrainFeatures = airborneTerrainFeaturesFromSession(
    context.session,
    context.targetHex ?? participants.targetUnit.position,
  );
  const targetToHitState = buildWeaponAttackTargetToHitState(
    participants.targetUnit,
    context.targetPartialCover,
    targetTerrainFeatures,
  );
  const volleyMinimumRange = strictestApplicableMinimumRange(
    context.weapons.map((weapon) => weapon.minRange),
    context.range,
    isGroundToGroundGameAttack(
      participants.attackerUnit,
      participants.targetUnit,
    ),
  );
  const targetPosition = context.targetHex ?? participants.targetUnit.position;
  const c3State =
    indirectFireResolution?.permitted && indirectFireResolution.isIndirect
      ? undefined
      : hydrateC3NetworkStateFromGameState(context.session.currentState);
  return calculateVolleyToHit(
    {
      rules: context.session.currentState.rangedRules,
      attacker: attackerToHitState,
      target: targetToHitState,
      rangeBracket: context.rangeBracket,
      range: context.range,
      minRange: volleyMinimumRange,
      weaponId: primaryWeapon?.weaponId,
      semiGuidedTagContext: buildSemiGuidedTagContext(
        context,
        participants,
        primaryWeapon,
        indirectFireResolution,
      ),
    },
    {
      attackerEntityId: context.attackerId,
      targetPosition,
      directProfiles: c3State
        ? context.weapons
            .filter((weapon) => weapon.mode !== 'Indirect')
            .map((weapon) => weaponRangeProfile(weapon))
        : [],
      c3State,
      targetingOptions:
        c3State &&
        buildC3TargetingOptions({
          targetId: participants.targetUnit.id,
          session: context.session,
          grid: context.grid,
          combatState: sessionCombatState(context.session),
          optionalRules: context.session.config.optionalRules,
          targetPosition,
        }),
    },
  ).toHitCalc;
}

/** To-hit modifiers of the woods, smoke and water between the two hexes. */
export function interveningTerrainModifiers(
  effects: IDeclareAttackContext['interveningTerrainEffects'],
): IToHitModifier[] {
  return effects
    .filter(({ modifier }) => modifier !== 0)
    .map(({ modifier, terrain, coord }) => ({
      name: 'Intervening terrain',
      value: modifier,
      source: 'terrain',
      description: `${terrain} at (${coord.q}, ${coord.r})`,
    }));
}

function addTerrainModifiers(
  modifiers: IToHitModifier[],
  context: IDeclareAttackContext,
  { attackerUnit, targetUnit }: IAttackParticipants,
): void {
  const { indirectFireResolution } = context;
  const relief = probeRelief({
    state: context.session.currentState,
    attackerId: context.attackerId,
    targetId: context.targetId,
    interveningEffects: context.interveningTerrainEffects,
    ...(indirectFireResolution?.permitted &&
      indirectFireResolution.isIndirect && {
        lineFrom: indirectFireResolution.spotterId,
      }),
    targetTerrain: airborneTerrainFeaturesFromSession(
      context.session,
      targetUnit.position,
    ),
  });
  modifiers.push(...relief);

  modifiers.push(
    ...interveningTerrainModifiers(context.interveningTerrainEffects),
  );

  if (context.targetTerrainModifier) {
    const { name, value, source, description } = context.targetTerrainModifier;
    modifiers.push({ name, value, source, description });
  }

  const imagingModifier = calculateEnhancedImagingTerrainModifier({
    abilities: unitAbilityIds(attackerUnit),
    neuralInterfaceActive: attackerUnit.neuralInterfaceActive,
    targetTerrain: terrainFeaturesAt(context.grid, targetUnit.position),
    target: targetUnit,
    interveningEffects: context.interveningTerrainEffects,
  });
  if (imagingModifier) modifiers.push(imagingModifier);
}

/** What a shot over an obstacle, on a spotter's word, adds to the number. */
export function indirectFireModifiers(
  indirectFireResolution: IIndirectFireResolution | undefined,
): IToHitModifier[] {
  if (
    !indirectFireResolution?.permitted ||
    !indirectFireResolution.isIndirect ||
    indirectFireResolution.toHitPenalty <= 0
  ) {
    return [];
  }

  return [
    {
      name: 'Indirect fire',
      value: indirectFireResolution.toHitPenalty,
      source: 'other',
    },
  ];
}

function buildAttackToHit(
  context: IDeclareAttackContext,
  participants: IAttackParticipants,
): IDeclaredAttackToHit {
  const { indirectFireResolution } = context;
  const toHitCalc = buildBaseToHit(
    context,
    participants,
    indirectFireResolution,
  );
  const modifiers: IToHitModifier[] = toHitCalc.modifiers.map((modifier) => ({
    name: modifier.name,
    value: modifier.value,
    source: modifier.source,
    description: modifier.description,
  }));
  addTerrainModifiers(modifiers, context, participants);
  modifiers.push(...indirectFireModifiers(indirectFireResolution));
  const marked: readonly IToHitModifier[] = applySemiGuidedTag(
    buildSemiGuidedTagContext(
      context,
      participants,
      context.weapons[0],
      indirectFireResolution,
    ),
    modifiers,
  );
  return {
    finalToHit: rangedTargetNumber(marked),
    indirectFireResolution,
    modifiers: marked,
  };
}

/**
 * A mount's own bracket. An older raw weapon without a range profile, or one
 * outside its own range, keeps the caller-supplied bracket.
 */
function mountRangeBracket(
  context: IDeclareAttackContext,
  weapon: IWeaponAttack,
): RangeBracket {
  if (!(weapon.longRange > 0)) return context.rangeBracket;
  const bracket = getWeaponRangeBracket(
    context.range,
    weaponRangeProfile(weapon),
  );
  return bracket === RangeBracket.OutOfRange ? context.rangeBracket : bracket;
}

export function buildDeclaredAttackToHit(
  context: IDeclareAttackContext,
  participants: IAttackParticipants,
): IDeclaredAttackToHit {
  const primary = buildAttackToHit(context, participants);
  if (context.weapons.length < 2) return primary;
  const mixedCategories = context.weapons.some(
    (w) => w.category !== itemAt(context.weapons, 0).category,
  );
  // MegaMek 48fcb2f64a1b, ComputeToHit.java:79-87 and
  // Compute.java:1311-1314,1480,1570,1670-1672. The volley summary stays
  // compatible with old events. Each mount uses its own inputs for the roll.
  const weaponToHits = context.weapons.map((weapon) => {
    const result = buildAttackToHit(
      {
        ...context,
        weapons: [weapon],
        rangeBracket: mountRangeBracket(context, weapon),
      },
      participants,
    );
    return { toHitNumber: result.finalToHit, modifiers: result.modifiers };
  });
  if (
    !mixedCategories &&
    weaponToHits.every(
      (shot) =>
        shot.toHitNumber === primary.finalToHit &&
        modifiersEqual(shot.modifiers, primary.modifiers),
    )
  )
    return primary;
  return { ...primary, weaponToHits };
}
