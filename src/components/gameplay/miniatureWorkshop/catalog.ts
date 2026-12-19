import type { IUnitIndexEntry } from '@/types/unit/UnitIndex';

/** @spec openspec/changes/add-miniature-workshop/specs/unit-sprite-system/spec.md */
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { IMiniatureRecipe, Stance } from './recipe';

import { alternateBodies } from './roster/alternateBodies';
import { assaults } from './roster/assaults';
import { heavies } from './roster/heavies';
import { lights } from './roster/lights';
import { mediums } from './roster/mediums';
import { scouts } from './roster/scouts';
import { skirmishers } from './roster/skirmishers';
import { specials } from './roster/specials';
import { strikers } from './roster/strikers';
import { titans } from './roster/titans';
import { vanguards } from './roster/vanguards';

export const workshopRoster: readonly IMiniatureRecipe[] = [
  ...scouts,
  ...lights,
  ...skirmishers,
  ...mediums,
  ...strikers,
  ...heavies,
  ...vanguards,
  ...assaults,
  ...titans,
  ...specials,
  ...alternateBodies,
];

export function modelConfiguration(stance: Stance): MechConfiguration {
  switch (stance) {
    case 'spider':
    case 'prowler':
    case 'carrier':
      return MechConfiguration.QUAD;
    case 'treads':
      return MechConfiguration.QUADVEE;
    case 'tripod':
      return MechConfiguration.TRIPOD;
    case 'winged':
      return MechConfiguration.LAM;
    default:
      return MechConfiguration.BIPED;
  }
}

/** The stock index exposes chassis and tonnage without loading every
 * construction file. Their combination identifies a single body layout
 * in this catalog. Coverage verifies that against every full definition.
 */
export function indexWorkshop(
  units: readonly Pick<IUnitIndexEntry, 'id' | 'chassis' | 'tonnage'>[],
  roster = workshopRoster,
): ReadonlyMap<string, ReadonlyMap<number, IMiniatureRecipe>> {
  const references = new Map(units.map((unit) => [unit.id, unit]));
  const index = new Map<string, Map<number, IMiniatureRecipe>>();
  for (const model of roster) {
    const reference = references.get(model.referenceId);
    if (!reference)
      throw new Error('Missing miniature reference ' + model.referenceId);
    const { chassis, tonnage } = reference;
    const bodies = index.get(chassis) ?? new Map<number, IMiniatureRecipe>();
    if (bodies.has(tonnage))
      throw new Error(
        'Duplicate miniature for ' + chassis + ' (' + tonnage + ' t)',
      );
    bodies.set(tonnage, model);
    index.set(chassis, bodies);
  }
  return index;
}
export type WorkshopEntry = Pick<
  IUnitIndexEntry,
  'id' | 'chassis' | 'variant' | 'tonnage'
> & {
  readonly variants: readonly string[];
  /** Exact catalog ids, aligned with `variants`. */
  readonly variantIds?: readonly string[];
};
export interface IWorkshopItem extends WorkshopEntry {
  readonly model: IMiniatureRecipe;
  readonly configuration: MechConfiguration;
}

export function workshopItems(
  entries: readonly WorkshopEntry[],
): readonly IWorkshopItem[] {
  const byId = new Map(
    workshopRoster.map((model) => [model.referenceId, model]),
  );
  return entries.map((entry) => {
    const model = byId.get(entry.id);
    if (!model) throw new Error('Missing workshop sculpt ' + entry.id);
    return { ...entry, model, configuration: modelConfiguration(model.stance) };
  });
}
