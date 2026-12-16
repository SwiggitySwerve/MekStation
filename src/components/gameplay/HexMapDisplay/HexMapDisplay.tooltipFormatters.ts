import type { ICombatRangeHex, IMovementRangeHex } from '@/types/gameplay';

import { CoverLevel } from '@/types/gameplay/TerrainTypes';
import {
  discloseCombatTargets,
  formatDisclosedCombatTargets,
  formatUnknownContactCount,
} from '@/utils/gameplay/combatTargetDisclosure';
import { formatCombatAmmoImpact } from '@/utils/gameplay/tacticalMapProjection.combatExplanation';

import { appliedCombatCoverModifier } from './HexCell.combatBadgeSummaries';
import { formatMovementModeLabel } from './HexCell.labels';

/**
 * Hover labels shared by the detailed, combined and compact tabletop
 * tooltips, so every view reads the same status and target wording.
 */
export function formatCombatHoverStatusLabel(
  combatInfo: ICombatRangeHex,
): string {
  const status = combatInfo.attackable
    ? 'Attack available'
    : combatInfo.hasTarget
      ? 'Blocked'
      : combatInfo.inRange
        ? 'In range'
        : 'Out of range';
  return combatInfo.toHitNumber !== undefined
    ? `${status} - TN${combatInfo.toHitNumber}`
    : status;
}

/**
 * Detailed-view target reading: visible target ids, with fogged or unlisted
 * contacts only counted (`combatTargetDisclosure`).
 */
export function formatCombatHoverTargetLabel(
  combatInfo: ICombatRangeHex,
): string {
  return formatDisclosedCombatTargets(combatInfo) ?? 'No target';
}

export function formatMovementHoverModeSuffix(
  movementInfo: Pick<IMovementRangeHex, 'movementMode' | 'movementType'>,
): string {
  return movementInfo.movementMode &&
    movementInfo.movementMode !== movementInfo.movementType
    ? ` via ${formatMovementModeLabel(movementInfo.movementMode)}`
    : '';
}

export function formatMovementHoverCost(mpCost: number): string {
  return Number.isFinite(mpCost) ? `${mpCost}` : 'X';
}

/** How the weapon label lists weapons: raw ids (detailed) or counts (compact). */
export enum CombatWeaponListing {
  Ids = 'ids',
  Counts = 'counts',
}

function listWeapons(
  weaponIds: readonly string[],
  listing: CombatWeaponListing,
  countSuffix: string,
): string {
  return listing === CombatWeaponListing.Counts
    ? `${weaponIds.length}${countSuffix}`
    : weaponIds.join(', ');
}

export function formatCombatWeaponLabel(
  combatInfo: ICombatRangeHex,
  listing: CombatWeaponListing = CombatWeaponListing.Ids,
): string | null {
  if (combatInfo.attackInvalidReason === 'OutOfAmmo') {
    return 'Weapons: no ammunition';
  }
  if (
    combatInfo.attackInvalidReason === 'InvalidTarget' &&
    combatInfo.attackInvalidDetails === 'No operational weapons'
  ) {
    return 'Weapons: none operational';
  }
  if (combatInfo.weaponIdsAvailable.length > 0) {
    return `Weapons: ${listWeapons(combatInfo.weaponIdsAvailable, listing, ' ready')}`;
  }
  if (combatInfo.weaponIdsInRange.length > 0) {
    return `Weapons in range: ${listWeapons(
      combatInfo.weaponIdsInRange,
      listing,
      '',
    )}; none in arc`;
  }
  if (combatInfo.hasTarget) return 'Weapons: none in range';
  return null;
}

export function formatCombatWeaponImpactLabel(
  combatInfo: ICombatRangeHex,
): string | null {
  if (!combatInfo.hasTarget) return null;
  if (combatInfo.availableWeaponImpacts.length === 0) return null;

  const ammoRows = combatInfo.availableWeaponImpacts
    .filter((impact) => impact.ammoConsumed > 0)
    .map((impact) => formatCombatAmmoImpact(impact, 'parenthetical'));
  const ammoLabel = ammoRows.length > 0 ? `; ammo ${ammoRows.join('; ')}` : '';
  const damageLabel =
    combatInfo.availableWeaponDamage > 0
      ? `; damage ${formatDamageValue(combatInfo.availableWeaponDamage)} listed${
          combatInfo.expectedDamage !== undefined
            ? `, ${formatDamageValue(combatInfo.expectedDamage)} expected`
            : ''
        }`
      : '';

  return `Impact: +${combatInfo.availableWeaponHeat} heat${ammoLabel}${damageLabel}`;
}

function formatDamageValue(value: number): string {
  return Number.isInteger(value) ? `${value}` : value.toFixed(1);
}

export function formatCombatVisibilityLabel(
  combatInfo: ICombatRangeHex,
): string | null {
  if (
    combatInfo.targetVisibilityState === 'none' &&
    combatInfo.targetUnitIds.length === 0
  ) {
    return null;
  }
  const stateLabel = formatCombatVisibilityStateLabel(
    combatInfo.targetVisibilityState,
  );
  const { disclosedUnitIds, unknownContactCount } =
    discloseCombatTargets(combatInfo);
  const visibleLabel =
    disclosedUnitIds.length > 0
      ? `visible ${disclosedUnitIds.join(', ')}`
      : null;
  const contactLabels = [
    visibleLabel,
    formatUnknownContactCount(unknownContactCount),
  ].filter(Boolean);
  return `Visibility: ${stateLabel}${
    contactLabels.length > 0 ? ` (${contactLabels.join('; ')})` : ''
  }`;
}

export function formatCombatCoverLabel(
  combatInfo: ICombatRangeHex,
): string | null {
  const appliedModifier = appliedCombatCoverModifier(combatInfo);
  if (
    combatInfo.targetCoverLevel === CoverLevel.None &&
    appliedModifier <= 0 &&
    !combatInfo.targetCoverReason &&
    !combatInfo.targetHullDownReason
  ) {
    return null;
  }
  const modifier = appliedModifier > 0 ? ` +${appliedModifier}` : '';
  const reasons = [
    combatInfo.targetCoverReason,
    combatInfo.targetHullDownReason,
  ].filter(Boolean);
  return `Cover: ${combatInfo.targetCoverLevel}${modifier}${
    reasons.length > 0 ? ` - ${reasons.join('; ')}` : ''
  }`;
}

export function formatToHitModifierLabel(
  combatInfo: ICombatRangeHex,
): string | null {
  if (!combatInfo.toHitModifiers || combatInfo.toHitModifiers.length === 0) {
    return null;
  }
  return `Modifiers: ${combatInfo.toHitModifiers
    .map(
      (modifier) =>
        `${modifier.name} ${modifier.value >= 0 ? '+' : ''}${modifier.value}`,
    )
    .join('; ')}`;
}

export function formatMovementPathSummaryLabel(
  movementInfo: IMovementRangeHex,
): string | null {
  const stepCount =
    movementInfo.path && movementInfo.path.length > 1
      ? movementInfo.path.length - 1
      : 0;
  if (stepCount === 0) return null;
  return `Path: ${stepCount} ${stepCount === 1 ? 'step' : 'steps'}`;
}

function formatCombatVisibilityStateLabel(
  state: ICombatRangeHex['targetVisibilityState'],
): string {
  switch (state) {
    case 'lastKnown':
      return 'last known';
    case 'mixed':
      return 'mixed';
    case 'hidden':
      return 'hidden';
    case 'visible':
      return 'visible';
    case 'none':
      return 'none';
  }
}
