/**
 * Pinned `TestAero.showCorrectCritical` validator for real native
 * `AeroSpaceFighter` and `ConvFighter` BLK documents.
 *
 * Pinned authority (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `TestAero.java:102-112, 209-248, 649-657, 668-757, 783-824, 1386-1407`
 *   - `TestXMLOption.java:76-77, 188-190` (`showCorrectCritical = true`)
 *   - `BLKAeroSpaceFighterFile.java:147-165, 201-215, 291-295`
 *   - `BLKConvFighterFile.java:118-129, 157-177, 246-250`
 *   - `BLKFile.java:404-482` (`loadSlotlessEquipment`)
 *   - `MiscType.java:1071-1312` (`getNumCriticalSlots`)
 *   - `WeaponTypeFlag.java:145` (`INTERNAL_REPRESENTATION`)
 *
 * Explicitly scoped to `TestAero` fighters only (`AeroSpaceFighter`, `ConvFighter`).
 * Leaves `FixedWingSupport` (`TestSupportVehicle`), `SmallCraft`/`DropShip`
 * (`TestSmallCraft`), `JumpShip`/`WarShip`/`SpaceStation` (`TestAdvancedAerospace`),
 * and partial non-native UI projections untouched.
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import type { AerospacePayloadResult } from './aerospacePayloadTypes';

import { hasNativeBlkHeader } from '../blkSourceMass';
import { computeAerospacePayload } from './aerospacePayload';
import {
  evaluateTestAeroAmmoRules,
  type TestAeroAmmoIssueCode,
} from './sourceCriticalAmmo';
import {
  collectFromPrecomputedPayload,
  collectLocatedMountsFallback,
  evaluateSlotlessEquipment,
} from './sourceCriticalMounts';
import {
  TEST_AERO_CHECK_ORDER,
  computeTestAeroAvailableSpace,
  type TestAeroAvailableSpace,
  type TestAeroFiringArc,
} from './sourceCriticalSpace';
import {
  isFighterAerospaceFamily,
  isFixedWingSupportSource,
  resolveAerospaceChassisFamily,
} from './sourceFamily';

/** `TestXMLOption.java:76-77, 188-190`: default `showCorrectCritical = true`. */
export const DEFAULT_SHOW_CORRECT_CRITICAL = true;

export type AerospaceCriticalIssueCode =
  | 'unallocated'
  | 'arc-weapon-overflow'
  | TestAeroAmmoIssueCode;

export interface AerospaceCriticalIssue {
  readonly code: AerospaceCriticalIssueCode;
  readonly message: string;
  readonly arc?: string;
  readonly equipmentId?: string;
}

export interface AerospaceSourceCriticalOptions {
  /** Optional `TestXMLOption.showCorrectCritical` toggle (default `true`). */
  readonly showCorrectCritical?: boolean;
  /** Optional precomputed payload to avoid decoding a BLK document twice. */
  readonly payload?: AerospacePayloadResult;
}

export interface AerospaceSourceCriticalResult {
  readonly isValid: boolean;
  readonly issues: readonly AerospaceCriticalIssue[];
  readonly errors: readonly string[];
  /** Explicit non-fatal metadata or input gaps (never guessed). */
  readonly gaps: readonly string[];
  /** Unresolved tokens skipped here (owned by `showFailedEquip`). */
  readonly unresolved: readonly string[];
  readonly availableSpace?: TestAeroAvailableSpace;
  readonly weaponCounts?: Readonly<Record<TestAeroFiringArc, number>>;
  readonly skipped?: boolean;
  readonly unavailable?: string;
}

/**
 * `WeaponTypeFlag.INTERNAL_REPRESENTATION` (`AltitudeBombAttack`, `DiveBombAttack`,
 * `SpaceBombAttack`, `InfantryAttack` at MegaMek `48fcb2f64`).
 */
const INTERNAL_REPRESENTATION_WEAPON_IDS: ReadonlySet<string> = new Set([
  'altitudebomb',
  'altbombattack',
  'divebomb',
  'divebombattack',
  'spacebomb',
  'spacebombattack',
  'attackswarmedmek',
]);

function isInternalRepresentationWeapon(
  equipmentId: string,
  lookupToken: string,
): boolean {
  const normalizedToken = lookupToken.toLowerCase().replace(/[^a-z0-9]/g, '');
  return (
    INTERNAL_REPRESENTATION_WEAPON_IDS.has(equipmentId) ||
    INTERNAL_REPRESENTATION_WEAPON_IDS.has(normalizedToken)
  );
}

/**
 * Evaluate pinned `TestAero.showCorrectCritical` rules on a native
 * `AeroSpaceFighter` or `ConvFighter` BLK document.
 */
export function evaluateAerospaceSourceCriticals(
  document: IBlkDocument,
  options: AerospaceSourceCriticalOptions = {},
): AerospaceSourceCriticalResult {
  if (
    !document ||
    typeof document.unitType !== 'string' ||
    !hasNativeBlkHeader(document) ||
    !document.equipmentByLocation ||
    typeof document.equipmentByLocation !== 'object'
  ) {
    return {
      isValid: true,
      issues: [],
      errors: [],
      gaps: [],
      unresolved: [],
      unavailable: 'Not a native aerospace BLK document',
    };
  }

  if (isFixedWingSupportSource(document.unitType)) {
    return {
      isValid: true,
      issues: [],
      errors: [],
      gaps: [],
      unresolved: [],
      unavailable:
        'FixedWingSupport verifies under TestSupportVehicle, not TestAero',
    };
  }

  const family = resolveAerospaceChassisFamily(document.unitType);
  if (!family || !isFighterAerospaceFamily(family)) {
    return {
      isValid: true,
      issues: [],
      errors: [],
      gaps: [],
      unresolved: [],
      unavailable: `TestAero.showCorrectCritical applies only to AeroSpaceFighter and ConvFighter, not ${document.unitType}`,
    };
  }

  if (options.showCorrectCritical === false) {
    return {
      isValid: true,
      issues: [],
      errors: [],
      gaps: [],
      unresolved: [],
      skipped: true,
    };
  }

  const payload =
    options.payload ?? computeAerospacePayload(document, { family });
  const located = payload.available
    ? collectFromPrecomputedPayload(
        payload.mounts,
        payload.facts.targetingComputerBasisTons,
      )
    : collectLocatedMountsFallback(document, family);

  const slotless = evaluateSlotlessEquipment(
    document,
    located.weapons,
    located.targetingComputerBasisTons,
  );

  const hasBlueShield = located.hasBlueShield || slotless.hasBlueShield;
  const issues: AerospaceCriticalIssue[] = [];
  const errors: string[] = [];
  const gaps: string[] = [...slotless.gaps];
  const unresolved: string[] = [...located.unresolved, ...slotless.unresolved];

  // 1. Unallocated equipment (TestAero.java:671-678).
  if (slotless.unallocatedNames.length > 0) {
    for (let i = 0; i < slotless.unallocatedNames.length; i++) {
      issues.push({
        code: 'unallocated',
        message: `Unallocated Equipment: ${slotless.unallocatedNames[i]}`,
        equipmentId: slotless.unallocatedIds[i],
      });
    }
    errors.push(
      `Unallocated Equipment:\n${slotless.unallocatedNames.join('\n')}`,
    );
  }

  // 2. Ammunition munition rules (TestAero.java:681-727).
  const ammoResult = evaluateTestAeroAmmoRules({
    weapons: located.weapons,
    miscMounts: located.miscMounts,
    ammoMounts: [...located.ammoMounts, ...slotless.slotlessAmmo],
  });
  for (const issue of ammoResult.issues) {
    issues.push({
      code: issue.code,
      message: issue.message,
      arc: issue.arc,
      equipmentId: issue.weaponId,
    });
    errors.push(issue.message);
  }
  gaps.push(...ammoResult.gaps);

  // 3. Per-arc weapon slot limits (TestAero.java:679-684, 729-754).
  const weaponCounts: Record<TestAeroFiringArc, number> = {
    Nose: 0,
    'Left Wing': 0,
    'Right Wing': 0,
    Aft: 0,
  };
  for (const weapon of located.weapons) {
    if (
      isInternalRepresentationWeapon(weapon.equipmentId, weapon.lookupToken)
    ) {
      continue;
    }
    if (Object.hasOwn(weaponCounts, weapon.arc)) {
      weaponCounts[weapon.arc as TestAeroFiringArc]++;
    }
  }

  const space = computeTestAeroAvailableSpace(document, {
    family,
    hasBlueShield,
  });
  gaps.push(...space.gaps);

  if (space.availableSpace) {
    for (const arc of TEST_AERO_CHECK_ORDER) {
      const limit = space.availableSpace[arc];
      const count = weaponCounts[arc];
      if (limit !== undefined && count > limit) {
        const message = `${arc} has ${count} weapons but it can only fit ${limit} weapons!`;
        issues.push({ code: 'arc-weapon-overflow', message, arc });
        errors.push(message);
      }
    }
  }

  return {
    isValid: errors.length === 0,
    issues,
    errors,
    gaps,
    unresolved,
    ...(space.availableSpace ? { availableSpace: space.availableSpace } : {}),
    weaponCounts,
  };
}

/**
 * Convenience wrapper returning MegaMek-compatible `TestAero.showCorrectCritical`
 * error strings (empty for non-`TestAero` families, partial UI projections, or
 * when `showCorrectCritical: false`).
 */
export function aerospaceSourceCriticalErrors(
  document: IBlkDocument,
  options?: AerospaceSourceCriticalOptions,
): string[] {
  return [...evaluateAerospaceSourceCriticals(document, options).errors];
}
