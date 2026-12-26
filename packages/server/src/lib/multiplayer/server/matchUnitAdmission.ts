/**
 * Which units a new hosted match takes, and what it calls them. Both are the
 * server's own reading of its catalog and its library of saved designs; a
 * request only says which unit it wants.
 */
import type { IMatchUnitBootstrapEntry } from '@/lib/multiplayer/server/IMatchStore';
import type { IEnvironmentalConditions } from '@/types/gameplay';

import {
  adaptUnit,
  adaptUnitFromData,
} from '@/engine/adapters/CompendiumAdapter';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { readServerCustomCombatDefinition } from '@/services/units/serverCustomCombatDefinition';
import { isCustomCombatReference } from '@/types/contracts/CustomCombatSnapshot';
import {
  assertCombatFamily,
  assertFamilyCanBattle,
  assertSurvivesAir,
  UnsupportedBattleUnitError,
} from '@/types/unit/CombatUnitFamily';
import { parseUnitReference } from '@/types/unit/UnitIndex';
import { logger } from '@/utils/logger';

const NOT_IN_CATALOG = 'This unit is not in the catalog. Choose another one.';

/** One unit a match cannot take, and the sentence its player reads. */
export interface IMatchUnitRefusal {
  readonly unitId: string;
  readonly error: string;
}

export class MatchUnitsRefusedError extends Error {
  constructor(readonly units: readonly IMatchUnitRefusal[]) {
    super(Array.from(new Set(units.map(({ error }) => error))).join(' '));
    this.name = 'MatchUnitsRefusedError';
  }
}

function catalogName(unitRef: string): string | undefined {
  return getNodeCanonicalUnitService().getIndexEntrySync(unitRef)?.name.trim();
}

/**
 * The name of a saved design as the library has it, or of a catalog unit;
 * undefined when neither has the unit.
 */
function designName(unitRef: string): string | undefined {
  if (!isCustomCombatReference(unitRef)) return catalogName(unitRef);
  const design = readServerCustomCombatDefinition(
    parseUnitReference(unitRef).id,
  );
  return design
    ? `${design.chassis} ${design.variant ?? ''}`.trim()
    : undefined;
}

/**
 * Names units by their design; a number follows only when a side has that
 * design more than once. A unit found nowhere keeps its name.
 */
export function nameMatchUnits(
  entries: readonly IMatchUnitBootstrapEntry[],
): readonly IMatchUnitBootstrapEntry[] {
  return entries.map((entry, index) => {
    const name = designName(entry.unitRef);
    if (name === undefined) return entry;
    const alike = (other: IMatchUnitBootstrapEntry): boolean =>
      other.side === entry.side && other.unitRef === entry.unitRef;
    const number = entries.slice(0, index + 1).filter(alike).length;
    return {
      ...entry,
      name: entries.filter(alike).length > 1 ? `${name} ${number}` : name,
    };
  });
}

/** Why a hosted battle cannot take this unit, or undefined. */
async function refusal(
  unitRef: string,
  conditions: Partial<IEnvironmentalConditions> | undefined,
  secret: boolean,
): Promise<string | undefined> {
  const { family } = parseUnitReference(unitRef);
  const name = catalogName(unitRef) ?? 'This unit';
  try {
    assertFamilyCanBattle(name, family);
    assertCombatFamily(family);
    let adapted;
    if (isCustomCombatReference(unitRef)) {
      adapted = await adaptUnit(unitRef, {}, readServerCustomCombatDefinition);
    } else {
      const unit = getNodeCanonicalUnitService().getByIdSync(unitRef);
      if (!unit) return NOT_IN_CATALOG;
      adapted = adaptUnitFromData(unit, family ? { family } : {});
    }
    if (adapted) assertSurvivesAir(name, adapted, conditions);
    return undefined;
  } catch (error) {
    if (error instanceof UnsupportedBattleUnitError) return error.message;
    // The log is on the computer of a host who may play against this unit.
    if (secret) logger.warn('[matchUnitAdmission] a hidden unit cannot battle');
    else logger.warn(`[matchUnitAdmission] '${unitRef}' cannot battle`, error);
    return `${name} cannot be used in a hosted battle yet. Choose another one.`;
  }
}

/**
 * The units of a new match, named by their designs. Throws
 * `MatchUnitsRefusedError` with every unit that does not exist or cannot be
 * used in a battle of this temperature and air, so the player hears it before the
 * match exists. With `secret` the log names no unit.
 */
export async function admitMatchUnits(
  entries: readonly IMatchUnitBootstrapEntry[],
  conditions?: Partial<IEnvironmentalConditions>,
  { secret = false }: { readonly secret?: boolean } = {},
): Promise<readonly IMatchUnitBootstrapEntry[]> {
  const refused: IMatchUnitRefusal[] = [];
  for (const { unitId, unitRef } of entries) {
    const error = await refusal(unitRef, conditions, secret);
    if (error) refused.push({ unitId, error });
  }
  if (refused.length > 0) throw new MatchUnitsRefusedError(refused);
  return nameMatchUnits(entries);
}
