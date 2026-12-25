/**
 * SPA Integration — Combat Modifier Aggregation
 * Combines all SPA modifiers for attacker/target into a single result.
 *
 * Wave 2b — Designation source of truth:
 *   The flat `designated*` fields on `IAttackerState` are now considered
 *   the WIRE format. Upstream callers should populate them from the
 *   pilot record via `populateAttackerDesignations()` (below) which
 *   reads `pilot.abilities[i].designation` through the typed
 *   `ISPADesignation` discriminated union. The modifier functions
 *   themselves continue to read flat fields — this keeps the regression
 *   suite green and contains the change.
 *
 * Phase 5 honour list (designation-aware SPAs wired today):
 *   - Weapon Specialist  (weapon_type)
 *   - Gunnery Specialist (weapon_category)
 *   - Blood Stalker      (target)
 *   - Range Master       (range_bracket)
 *   - Environmental Specialist (represented fog/snow/rain/wind terrain/environment slices)
 *
 * Follow-up notes:
 *   - Sandblaster        (weapon_type damage modifier; cluster path consumes
 *                         `designatedWeaponType` outside to-hit aggregation)
 *   - Human TRO          (weapon_type critical hit shift)
 *   - Terrain Master and remaining Environmental Specialist variants (terrain)
 *   - Oblique Attacker terrain refinement (currently unconditional)
 */

import type { RangeBracket } from '@/types/gameplay';
import type {
  IToHitModifierDetail,
  IAttackerState,
  ITargetState,
} from '@/types/gameplay';
import type { IPilot, IPilotAbilityRef } from '@/types/pilot';

import {
  isRangeBracketDesignation,
  isTargetDesignation,
  isTerrainDesignation,
  isUnitTypeDesignation,
  isWeaponCategoryDesignation,
  isWeaponTypeDesignation,
  type SPAUnitType,
} from '@/types/pilot/SPADesignation';

import { infantryKind } from '../infantry/identity';
import { calculateMultiTracModifier } from '../quirkModifiers/defensiveQuirks';
import { calculateBloodStalkerModifier } from './abilityModifiers';
import { calculateMultiTaskerModifier } from './abilityModifiers';
import { calculateJumpingJackModifier } from './abilityModifiers';
import { calculateShakyStickModifier } from './abilityModifiers';
import { calculateTerrainMasterDefensiveToHitModifier } from './abilityModifiers';
import { calculateVdniRangedToHitModifier } from './abilityModifiers';
import { calculateSensoryImplantModifier } from './abilityModifiers';
import { hasSPA } from './canonicalize';
import { calculateInfantryTargetModifiers } from './infantryAbilityModifiers';
import { calculateWeaponSpecialistModifier } from './weaponSpecialists';
import { calculateGunnerySpecialistModifier } from './weaponSpecialists';
import { calculateGunneryClassModifier } from './weaponSpecialists';
import { calculateRangeMasterModifier } from './weaponSpecialists';
import { calculateSniperModifier } from './weaponSpecialists';

interface IAttackerDesignationFields {
  designatedWeaponType?: string;
  designatedWeaponCategory?: string;
  designatedTargetId?: string;
  designatedRangeBracket?: RangeBracket;
  designatedEnvironment?: string;
  designatedClusterWeaponType?: string;
  designatedUnitType?: SPAUnitType;
}

export function calculateAttackerSPAModifiers(
  attacker: IAttackerState,
  target: ITargetState,
  rangeBracket: RangeBracket,
  currentRangeModifier: number,
): readonly IToHitModifierDetail[] {
  const attackerAbilities = attacker.abilities ?? [];
  const targetAbilities = target.abilities ?? [];

  if (attackerAbilities.length === 0 && targetAbilities.length === 0) {
    return [];
  }

  const modifiers: IToHitModifierDetail[] = [];

  // Weapon Specialist
  const weaponSpecMod = calculateWeaponSpecialistModifier(
    attackerAbilities,
    attacker.weaponType,
    attacker.designatedWeaponType,
  );
  if (weaponSpecMod) modifiers.push(weaponSpecMod);

  // Gunnery Specialist, unless Weapon Specialist supersedes it on this shot
  // (ComputeAbilityMods.java:124-127).
  const gunnSpecMod = weaponSpecMod
    ? null
    : calculateGunnerySpecialistModifier(
        attackerAbilities,
        attacker.weaponCategory,
        attacker.designatedWeaponCategory,
      );
  if (gunnSpecMod) modifiers.push(gunnSpecMod);

  const gunnClassMod = calculateGunneryClassModifier(
    attackerAbilities,
    attacker.weaponCategory,
  );
  if (gunnClassMod) modifiers.push(gunnClassMod);

  // Blood Stalker
  const bloodMod = calculateBloodStalkerModifier(
    attackerAbilities,
    attacker.targetId,
    attacker.designatedTargetId,
  );
  if (bloodMod) modifiers.push(bloodMod);

  // Range Master. A platoon's weapons use their own range table, which no
  // range ability changes (Compute.java:1679-1686).
  const rangeMasterMod =
    infantryKind(attacker) === 'platoon'
      ? null
      : calculateRangeMasterModifier(
          attackerAbilities,
          rangeBracket,
          attacker.designatedRangeBracket,
          currentRangeModifier,
        );
  if (rangeMasterMod) modifiers.push(rangeMasterMod);

  // Sniper halves what Range Master leaves.
  const sniperMod = calculateSniperModifier(
    attackerAbilities,
    currentRangeModifier + (rangeMasterMod?.value ?? 0),
  );
  if (sniperMod) modifiers.push(sniperMod);

  // Multi-Tasker. Where Multi-Trac cancels the secondary target penalty there
  // is none left to ease (Compute.java:2656 returns before :2750).
  const secondary = attacker.secondaryTarget;
  if (
    secondary?.isSecondary &&
    !calculateMultiTracModifier(
      attacker.unitQuirks ?? [],
      true,
      secondary.inFrontArc,
      secondary.inRearArc,
    )
  ) {
    const multiMod = calculateMultiTaskerModifier(attackerAbilities, true);
    if (multiMod) modifiers.push(multiMod);
  }

  // Jumping Jack
  if (!infantryKind(attacker)) {
    const jumpMod = calculateJumpingJackModifier(
      attackerAbilities,
      attacker.movementType,
    );
    if (jumpMod) modifiers.push(jumpMod);
  }

  const terrainMasterDefensiveMod =
    calculateTerrainMasterDefensiveToHitModifier(
      targetAbilities,
      target.movementType,
      target.terrainFeatures ?? [],
    );
  if (terrainMasterDefensiveMod) modifiers.push(terrainMasterDefensiveMod);

  modifiers.push(...calculateInfantryTargetModifiers(target));

  const shakyStickMod = calculateShakyStickModifier(
    targetAbilities,
    target.isAirborne,
    attacker.isAirborne,
  );
  if (shakyStickMod) modifiers.push(shakyStickMod);

  const vdniMod = calculateVdniRangedToHitModifier(
    attackerAbilities,
    attacker.neuralInterfaceActive ?? true,
  );
  if (vdniMod) modifiers.push(vdniMod);

  const sensoryMod = calculateSensoryImplantModifier(
    attackerAbilities,
    infantryKind(attacker) === 'platoon',
    attacker.neuralInterfaceActive,
  );
  if (sensoryMod) modifiers.push(sensoryMod);

  return modifiers;
}

export function collectAttackerDesignations(
  abilities: readonly IPilotAbilityRef[],
): IAttackerDesignationFields {
  const designations: IAttackerDesignationFields = {};

  for (const ability of abilities) {
    applyAttackerDesignation(ability, designations);
  }

  return designations;
}

function applyAttackerDesignation(
  ability: IPilotAbilityRef,
  designations: IAttackerDesignationFields,
): void {
  const designation = ability.designation;
  if (!designation) return;

  if (isUnitTypeDesignation(designation)) {
    designations.designatedUnitType = designation.unitType;
    return;
  }

  if (isWeaponTypeDesignation(designation)) {
    const weapon = designation.displayLabel || designation.weaponTypeId;
    // A pilot may own both abilities, each for its own gun.
    if (hasSPA([ability.abilityId], 'sandblaster')) {
      designations.designatedClusterWeaponType = weapon;
    } else {
      designations.designatedWeaponType = weapon;
    }
    return;
  }

  if (isWeaponCategoryDesignation(designation)) {
    designations.designatedWeaponCategory = designation.category;
    return;
  }

  if (isTargetDesignation(designation)) {
    if (designation.targetUnitId) {
      designations.designatedTargetId = designation.targetUnitId;
    }
    return;
  }

  if (isRangeBracketDesignation(designation)) {
    designations.designatedRangeBracket = designation.bracket as RangeBracket;
    return;
  }

  if (!isTerrainDesignation(designation)) return;
  if (!hasSPA([ability.abilityId], 'env_specialist')) return;

  designations.designatedEnvironment = designation.terrainTypeId;
}

function mergeAttackerDesignations(
  base: IAttackerState,
  designations: IAttackerDesignationFields,
): IAttackerState {
  return {
    ...base,
    designatedWeaponType:
      base.designatedWeaponType ?? designations.designatedWeaponType,
    designatedWeaponCategory:
      base.designatedWeaponCategory ?? designations.designatedWeaponCategory,
    designatedTargetId:
      base.designatedTargetId ?? designations.designatedTargetId,
    designatedRangeBracket:
      base.designatedRangeBracket ?? designations.designatedRangeBracket,
    designatedEnvironment:
      base.designatedEnvironment ?? designations.designatedEnvironment,
  };
}

// =============================================================================
// Wave 2b — designation hand-off
// =============================================================================

/**
 * Map a pilot's stored designations onto the flat `designated*` fields of
 * `IAttackerState`. Upstream attack-resolution code calls this once per
 * attack to populate the wire format, so the modifier functions can keep
 * reading the flat fields they always have. Source of truth is the typed
 * `pilot.abilities[i].designation` discriminated union — this function
 * is the single place that bridges typed → flat.
 *
 * Mapping:
 *   - Weapon Specialist  → `designatedWeaponType`
 *   - Gunnery Specialist → `designatedWeaponCategory`
 *   - Blood Stalker      → `designatedTargetId` (skips empty/deferred ids)
 *   - Range Master       → `designatedRangeBracket`
 *   - Environmental Specialist → `designatedEnvironment`
 *
 * Non-env-specialist terrain and skill designation kinds aren't yet consumed
 * by the combat layer; they're intentionally ignored here. Callers that need
 * them today should reach for `getPilotDesignation()` on `PilotService`.
 */
export function populateAttackerDesignations(
  pilot: Pick<IPilot, 'abilities'>,
  base: IAttackerState,
): IAttackerState {
  // Preserve any caller-supplied overrides — only fill in fields the
  // caller didn't set. This keeps tests that hand-craft an attacker
  // state passing without us clobbering their inputs.
  return mergeAttackerDesignations(
    base,
    collectAttackerDesignations(pilot.abilities),
  );
}
