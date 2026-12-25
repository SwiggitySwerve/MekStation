/**
 * Whether a design may carry the other technology base's equipment.
 *
 * MegaMek 48fcb2f64 TestEntity.java:1248-1303 lists such equipment on a design
 * that is not mixed only when the declared level fails to cover the design. In
 * the level itself that is an Introductory design carrying Clan equipment (the
 * Clans have no Introductory level): at Standard and above MegaMek accepts it.
 * Ammunition is judged by its level alone (:1271-1287).
 */
import { RulesLevel } from '@/types/enums/RulesLevel';

import { techRouteId } from './equipmentBVCatalogData';
import { getEquipmentEntry } from './equipmentBVResolver';
import {
  classifyEquipmentTechBase,
  type IIntroYearEquipmentRecord,
  isAmmoExcludedFromIntroYear,
  stripEquipmentMountDecorators,
} from './equipmentIntroduction';

export interface IMixedTechnologySource {
  readonly rulesLevel: string | undefined;
  /** The design is marked as mixed technology. */
  readonly mixed: boolean;
  /** Chassis technology base. */
  readonly clan: boolean;
  readonly equipment: readonly string[];
  readonly resolve?: (
    name: string,
  ) =>
    | Pick<IIntroYearEquipmentRecord, 'id' | 'name' | 'techBase' | 'category'>
    | undefined;
}

export function mixedTechnologyErrors(
  source: IMixedTechnologySource,
): string[] {
  if (
    source.mixed ||
    source.clan ||
    source.rulesLevel !== RulesLevel.INTRODUCTORY
  ) {
    return [];
  }
  const resolve =
    source.resolve ??
    ((name: string) => getEquipmentEntry(techRouteId(name, false) ?? name));

  const refused = new Map<string, string>();
  for (const raw of source.equipment) {
    const name = stripEquipmentMountDecorators(raw);
    const entry = name ? resolve(name) : undefined;
    if (!entry || isAmmoExcludedFromIntroYear(name, entry)) continue;
    if (classifyEquipmentTechBase(entry.techBase) !== 'CLAN') continue;
    refused.set(
      entry.id,
      `${entry.name} is Clan technology, which an ${RulesLevel.INTRODUCTORY} design that is not mixed technology cannot carry`,
    );
  }
  return [...refused.values()];
}
