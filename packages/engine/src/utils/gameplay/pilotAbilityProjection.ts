/**
 * Pure assigned-pilot SPA projection for new encounter and skirmish launches.
 *
 * Reuses the canonical SPA registry (`@/lib/spa`), legacy pilot SPA table
 * (`@/types/pilot/SpecialAbilities`), and typed designation bridge
 * (`populateAttackerDesignations`) without dragging in services, API clients,
 * Zustand stores, or SQLite.
 *
 * Preserves recognized stored SPA ids rather than collapsing legacy aliases
 * such as `toughness` -> `pain_resistance` or `iron-will` -> `iron_man`, so
 * source-backed consciousness and ammo-explosion resolvers retain their exact
 * MegaMek boundaries (`PilotOptions.java:101-102`, `OptionsConstants.java:209-210`
 * at `goalPins.megamek` = `48fcb2f64a1b3f2d575707ce5653dad64927b587`).
 *
 * @spec openspec/changes/full-combat-parity/specs/spa-combat-integration/spec.md
 */

import type { IPilot, IPilotAbilityRef } from '@/types/pilot';

import { CANONICAL_SPA_CATALOG, resolveSPAId } from '@/lib/spa';
import {
  MovementType,
  RangeBracket,
  type IAttackerState,
  type IGameUnit,
} from '@/types/gameplay';
import { SPECIAL_ABILITIES } from '@/types/pilot/SpecialAbilities';
import { populateAttackerDesignations } from '@/utils/gameplay/spaModifiers/integration';

export type PilotAbilityProjection = Pick<
  IGameUnit,
  | 'abilities'
  | 'designatedWeaponType'
  | 'designatedWeaponCategory'
  | 'designatedTargetId'
  | 'designatedRangeBracket'
  | 'designatedEnvironment'
>;

const VALID_RANGE_BRACKETS: ReadonlySet<string> = new Set(
  Object.values(RangeBracket),
);

const EMPTY_ATTACKER_BASE: IAttackerState = {
  gunnery: 4,
  movementType: MovementType.Stationary,
  heat: 0,
  damageModifiers: [],
};

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0
    ? value
    : undefined;
}

function validRangeBracket(value: unknown): RangeBracket | undefined {
  return typeof value === 'string' && VALID_RANGE_BRACKETS.has(value)
    ? (value as RangeBracket)
    : undefined;
}

/**
 * True when `rawId` is a recognized SPA id in either the canonical SPA catalog
 * (including registered compatibility aliases) or the pilot-system SPA table.
 * Rejects blank strings, unknown ids, and `Object.prototype` keys.
 */
export function isTrustedPilotAbilityId(rawId: unknown): rawId is string {
  if (typeof rawId !== 'string' || rawId.length === 0) {
    return false;
  }
  if (Object.hasOwn(CANONICAL_SPA_CATALOG, rawId)) {
    return true;
  }
  if (Object.hasOwn(SPECIAL_ABILITIES, rawId)) {
    return true;
  }
  return (
    !Object.hasOwn(Object.prototype, rawId) && resolveSPAId(rawId) !== null
  );
}

/**
 * Filter raw SPA id strings to recognized ids, deduplicating in order while
 * preserving exact stored ids so source-backed resolvers keep legacy-alias
 * isolation (`toughness`, `iron-will`). Returns `undefined` when empty so
 * callers omit `abilities` from `IGameUnit` / `GameCreated`.
 */
export function projectTrustedPilotAbilityIds(
  rawIds: readonly string[] | undefined,
): readonly string[] | undefined {
  if (!rawIds || rawIds.length === 0) {
    return undefined;
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const rawId of rawIds) {
    if (!isTrustedPilotAbilityId(rawId) || seen.has(rawId)) {
      continue;
    }
    seen.add(rawId);
    out.push(rawId);
  }
  return out.length > 0 ? out : undefined;
}

/**
 * Project a trusted assigned `IPilot`'s recognized SPAs and typed designations
 * into optional `IGameUnit` fields. Returns `{}` when no pilot or no trusted
 * abilities exist so `GameCreated` stays byte-identical for plain units.
 */
export function projectAssignedPilotAbilities(
  pilot: Pick<IPilot, 'abilities'> | undefined,
): PilotAbilityProjection {
  if (
    !pilot ||
    !Array.isArray(pilot.abilities) ||
    pilot.abilities.length === 0
  ) {
    return {};
  }

  const trustedRefs: IPilotAbilityRef[] = [];
  const rawIds: string[] = [];
  for (const ref of pilot.abilities) {
    if (!ref || !isTrustedPilotAbilityId(ref.abilityId)) {
      continue;
    }
    trustedRefs.push(ref);
    rawIds.push(ref.abilityId);
  }

  const abilities = projectTrustedPilotAbilityIds(rawIds);
  if (!abilities) {
    return {};
  }

  const populated = populateAttackerDesignations(
    { abilities: trustedRefs },
    EMPTY_ATTACKER_BASE,
  );
  const designatedWeaponType = nonEmptyString(populated.designatedWeaponType);
  const designatedWeaponCategory = nonEmptyString(
    populated.designatedWeaponCategory,
  );
  const designatedTargetId = nonEmptyString(populated.designatedTargetId);
  const designatedRangeBracket = validRangeBracket(
    populated.designatedRangeBracket,
  );
  const designatedEnvironment = nonEmptyString(populated.designatedEnvironment);

  return {
    abilities,
    ...(designatedWeaponType !== undefined ? { designatedWeaponType } : {}),
    ...(designatedWeaponCategory !== undefined
      ? { designatedWeaponCategory }
      : {}),
    ...(designatedTargetId !== undefined ? { designatedTargetId } : {}),
    ...(designatedRangeBracket !== undefined ? { designatedRangeBracket } : {}),
    ...(designatedEnvironment !== undefined ? { designatedEnvironment } : {}),
  };
}

/**
 * Re-validate a skirmish pilot snapshot's optional SPA ids and flat
 * designations before writing them onto `IGameUnit`.
 */
export function projectSkirmishPilotAbilities(
  pilot: PilotAbilityProjection | null | undefined,
): PilotAbilityProjection {
  if (!pilot) {
    return {};
  }
  const abilities = projectTrustedPilotAbilityIds(pilot.abilities);
  if (!abilities) {
    return {};
  }
  const designatedWeaponType = nonEmptyString(pilot.designatedWeaponType);
  const designatedWeaponCategory = nonEmptyString(
    pilot.designatedWeaponCategory,
  );
  const designatedTargetId = nonEmptyString(pilot.designatedTargetId);
  const designatedRangeBracket = validRangeBracket(
    pilot.designatedRangeBracket,
  );
  const designatedEnvironment = nonEmptyString(pilot.designatedEnvironment);

  return {
    abilities,
    ...(designatedWeaponType !== undefined ? { designatedWeaponType } : {}),
    ...(designatedWeaponCategory !== undefined
      ? { designatedWeaponCategory }
      : {}),
    ...(designatedTargetId !== undefined ? { designatedTargetId } : {}),
    ...(designatedRangeBracket !== undefined ? { designatedRangeBracket } : {}),
    ...(designatedEnvironment !== undefined ? { designatedEnvironment } : {}),
  };
}
