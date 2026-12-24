/**
 * Pure assigned-pilot SPA projection for new encounter and skirmish launches.
 *
 * Reuses the canonical SPA registry (`@/lib/spa`), the removed-ability ids
 * (`@/types/pilot/SpecialAbilities`), and typed designation bridge
 * (`collectAttackerDesignations`) without dragging in services, API clients,
 * Zustand stores, or SQLite.
 *
 * Preserves recognized stored SPA ids rather than collapsing legacy aliases
 * such as `toughness` -> `pain_resistance` or `iron-will` -> `iron_man`, so
 * source-backed consciousness and ammo-explosion resolvers retain their exact
 * MegaMek boundaries (`PilotOptions.java:101-102`, `OptionsConstants.java:209-210`
 * at `goalPins.megamek` = `48fcb2f64a1b3f2d575707ce5653dad64927b587`).
 */

import type { IPilot, IPilotAbilityRef } from '@/types/pilot';

import { CANONICAL_SPA_CATALOG, resolveSPAId } from '@/lib/spa';
import { ForcePosition } from '@/types/force/ForceInterfaces';
import { GameSide, RangeBracket, type IGameUnit } from '@/types/gameplay';
import { SPA_UNIT_TYPES } from '@/types/pilot/SPADesignation';
import { RETIRED_PILOT_ABILITIES } from '@/types/pilot/SpecialAbilities';
import { hasSPA } from '@/utils/gameplay/spaModifiers/canonicalize';
import { EDGE_OFF } from '@/utils/gameplay/spaModifiers/edgeOff';
import { deriveEdgePointCountFromPilotAbilities } from '@/utils/gameplay/spaModifiers/edgeTriggers';
import { collectAttackerDesignations } from '@/utils/gameplay/spaModifiers/integration';

export type PilotAbilityProjection = Pick<
  IGameUnit,
  | 'abilities'
  | 'designatedWeaponType'
  | 'designatedWeaponCategory'
  | 'designatedTargetId'
  | 'designatedRangeBracket'
  | 'designatedEnvironment'
  | 'designatedClusterWeaponType'
  | 'designatedUnitType'
  | 'edgePointsRemaining'
  | 'commandsForce'
>;

const VALID_RANGE_BRACKETS: ReadonlySet<string> = new Set(
  Object.values(RangeBracket),
);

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

/** The choices made for a pilot's abilities, without blank or unknown values. */
function checkedChoices(
  from: Omit<
    PilotAbilityProjection,
    | 'abilities'
    | 'commandsForce'
    | 'designatedRangeBracket'
    | 'edgePointsRemaining'
  > & {
    readonly designatedRangeBracket?: string;
  },
): Omit<
  PilotAbilityProjection,
  'abilities' | 'commandsForce' | 'edgePointsRemaining'
> {
  const choices = {
    designatedWeaponType: nonEmptyString(from.designatedWeaponType),
    designatedWeaponCategory: nonEmptyString(from.designatedWeaponCategory),
    designatedTargetId: nonEmptyString(from.designatedTargetId),
    designatedRangeBracket: validRangeBracket(from.designatedRangeBracket),
    designatedEnvironment: nonEmptyString(from.designatedEnvironment),
    designatedClusterWeaponType: nonEmptyString(
      from.designatedClusterWeaponType,
    ),
    designatedUnitType: SPA_UNIT_TYPES.find(
      (type) => type === from.designatedUnitType,
    ),
  };
  return Object.fromEntries(
    Object.entries(choices).filter(([, value]) => value !== undefined),
  );
}

/**
 * True when `rawId` is a recognized SPA id in either the canonical SPA catalog
 * (including registered compatibility aliases) or a removed ability a saved
 * pilot may still own.
 * Rejects blank strings, unknown ids, and `Object.prototype` keys.
 */
function isTrustedPilotAbilityId(rawId: unknown): rawId is string {
  if (typeof rawId !== 'string' || rawId.length === 0) {
    return false;
  }
  if (Object.hasOwn(CANONICAL_SPA_CATALOG, rawId)) {
    return true;
  }
  if (Object.hasOwn(RETIRED_PILOT_ABILITIES, rawId)) {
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
function projectTrustedPilotAbilityIds(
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
 * The Edge points these abilities give for the battle being set up: none when
 * the battle's optional rules play without Edge.
 */
function newBattleEdge(
  abilities: readonly string[],
  optionalRules: readonly string[] | undefined,
): Pick<PilotAbilityProjection, 'edgePointsRemaining'> {
  if (optionalRules?.includes(EDGE_OFF)) return {};
  const points = deriveEdgePointCountFromPilotAbilities(abilities);
  return points === undefined ? {} : { edgePointsRemaining: points };
}

/**
 * Marks the pilot in the force's lead slot, whose Combat Sense or Combat
 * Paralysis decides how the force rolls initiative. Other pilots stay unmarked,
 * so openings without the two abilities keep their bytes.
 */
function forceCommand(
  abilities: readonly string[],
  position: ForcePosition | undefined,
): Pick<PilotAbilityProjection, 'commandsForce'> {
  return (position === ForcePosition.Lead ||
    position === ForcePosition.Commander) &&
    (hasSPA(abilities, 'atow_combat_sense') ||
      hasSPA(abilities, 'atow_combat_paralysis'))
    ? { commandsForce: true }
    : {};
}

/**
 * Who leads each side of a battle whose units come without a force: the unit
 * `isCommander` names, else the side's first.
 */
export function withForceLeaders(
  units: readonly IGameUnit[],
  isCommander: (unit: IGameUnit) => boolean = () => false,
): IGameUnit[] {
  const leaders = Object.values(GameSide).map((side) => {
    const own = units.filter((unit) => unit.side === side);
    return own.find(isCommander) ?? own[0];
  });
  return units.map((unit) =>
    leaders.includes(unit)
      ? { ...unit, ...forceCommand(unit.abilities ?? [], ForcePosition.Lead) }
      : unit,
  );
}

/**
 * Project a trusted assigned `IPilot`'s recognized SPAs and typed designations
 * into optional `IGameUnit` fields. Returns `{}` when no pilot or no trusted
 * abilities exist so `GameCreated` stays byte-identical for plain units.
 */
export function projectAssignedPilotAbilities(
  pilot: Pick<IPilot, 'abilities'> | undefined,
  optionalRules?: readonly string[],
  position?: ForcePosition,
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

  return {
    abilities,
    ...newBattleEdge(abilities, optionalRules),
    ...checkedChoices(collectAttackerDesignations(trustedRefs)),
    ...forceCommand(abilities, position),
  };
}

/**
 * Re-validate a skirmish pilot snapshot's optional SPA ids and flat
 * designations before writing them onto `IGameUnit`.
 */
export function projectSkirmishPilotAbilities(
  pilot: PilotAbilityProjection | null | undefined,
  optionalRules?: readonly string[],
): PilotAbilityProjection {
  if (!pilot) {
    return {};
  }
  const abilities = projectTrustedPilotAbilityIds(pilot.abilities);
  if (!abilities) {
    return {};
  }
  return {
    abilities,
    ...newBattleEdge(abilities, optionalRules),
    ...checkedChoices(pilot),
  };
}
