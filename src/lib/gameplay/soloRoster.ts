/**
 * Project only the player's disclosed roster. Read the same movement
 * profiles and represented tonnage as the interactive session, once per
 * roster, without supplying any inferred opponent facts.
 * @spec openspec/specs/game-engine-orchestration/spec.md
 */
import type { IWeapon } from '@/types/gameplay/CombatWeaponTypes';
import type { IMovementCapability } from '@/types/gameplay/HexGridInterfaces';

import {
  projectAdaptedUnits,
  type IAdaptedUnitFacts,
} from '@/utils/gameplay/adaptedUnitProjection';

import { buildEventWeaponLookup } from './battleWeaponNames';

/** One of the player's own combat profiles, as the solo board reads it. */
export interface ISoloCombatProfile extends IAdaptedUnitFacts {
  readonly weapons: readonly IWeapon[];
}

interface ISoloRoster {
  readonly playerIds: ReadonlySet<string>;
  readonly movementByUnit: ReadonlyMap<string, IMovementCapability>;
  readonly tonnageByUnit: ReadonlyMap<string, number>;
  readonly weaponNames: Readonly<Record<string, string>>;
}

export function projectSoloRoster(
  playerAdapted: readonly ISoloCombatProfile[],
): ISoloRoster {
  const { movementByUnit, tonnageByUnit } = projectAdaptedUnits(playerAdapted);
  const weaponNames = buildEventWeaponLookup(
    Object.fromEntries(playerAdapted.map((unit) => [unit.id, unit.weapons])),
  );
  return {
    playerIds: new Set(playerAdapted.map((unit) => unit.id)),
    movementByUnit,
    tonnageByUnit,
    weaponNames,
  };
}
