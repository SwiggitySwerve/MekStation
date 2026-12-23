import type { IQuickGameUnitRequest } from '@/types/quickgame';

import { adaptUnit } from '@/engine/adapters/CompendiumAdapter';
import { resolveQuickGameDefinitionBV } from '@/lib/battle-session/quickGameBV';
import { fetchCanonicalCatalogSnapshot } from '@/lib/campaign/readiness/canonicalCatalogAdmission';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';

import {
  listCampaignSavedDesigns,
  type ICampaignSavedDesign,
} from './listCampaignSavedDesigns';

export class SavedQuickGameDesignError extends Error {}

/** Reuse the same server eligibility boundary as campaign launch. */
export async function listQuickGameSavedDesigns(): Promise<
  readonly ICampaignSavedDesign[]
> {
  const [designs, catalog] = await Promise.all([
    listCampaignSavedDesigns(),
    fetchCanonicalCatalogSnapshot(),
  ]);
  if (catalog.status !== 'ready' || !catalog.customCombatRefs) {
    throw new SavedQuickGameDesignError(
      'Saved combat designs are unavailable. Retry the catalog.',
    );
  }
  return designs.filter((design) => catalog.customCombatRefs?.has(design.id));
}

/** Build display/force values from the exact saved construction; launch still revalidates it. */
export async function loadQuickGameSavedDesign(
  id: string,
): Promise<IQuickGameUnitRequest> {
  const registry = getEquipmentRegistry();
  const outcome = await registry.initialize();
  if (outcome !== 'ready') {
    throw new SavedQuickGameDesignError(
      outcome === 'interrupted'
        ? 'Equipment loading was interrupted. Retry the saved design.'
        : (registry.getError()?.message ??
            "Can't load equipment data. Retry the saved design."),
    );
  }
  await getEquipmentLookupService().initialize();
  const adapted = await adaptUnit(id);
  const definition = adapted?.customUnitDefinition;
  if (!adapted || !definition) {
    throw new SavedQuickGameDesignError(
      'The saved design is unavailable or unsupported for combat.',
    );
  }

  let bv: number;
  try {
    bv = resolveQuickGameDefinitionBV(definition);
  } catch (error) {
    throw new SavedQuickGameDesignError(
      error instanceof Error
        ? `Unable to calculate Battle Value for saved design: ${error.message}`
        : 'Unable to calculate Battle Value for saved design.',
    );
  }

  const chassis = definition.chassis;
  const variant = definition.model ?? '';
  const name = variant ? `${chassis} ${variant}` : chassis;

  return {
    sourceUnitId: id,
    name,
    chassis,
    variant,
    tonnage: definition.tonnage,
    bv,
    maxArmor: { ...adapted.armor },
    maxStructure: { ...adapted.structure },
  };
}
