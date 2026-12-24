import { getFamilyForUnitType } from '@/services/units/unitLoaderService/definitionTypes';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { campaignFieldsFamily } from '@/types/unit/CombatUnitFamily';
import { formatUnitReference } from '@/types/unit/UnitIndex';

import {
  listCampaignSavedDesigns,
  type ICampaignSavedDesign,
} from './listCampaignSavedDesigns';

/**
 * The saved designs a new campaign's roster can take. Each `id` is the
 * design's reference, which names the family of anything but a 'Mech. The
 * server checks the design itself when the campaign starts.
 */
export async function listCampaignRosterDesigns(): Promise<
  readonly ICampaignSavedDesign[]
> {
  const designs = await listCampaignSavedDesigns();
  return designs.flatMap((design) => {
    const { id, unitType = '' } = design;
    const family = getFamilyForUnitType(unitType);
    // Combat takes no other saved 'Mech type.
    if (family === 'battlemechs' && unitType !== UnitType.BATTLEMECH) return [];
    return campaignFieldsFamily(family)
      ? [{ ...design, id: formatUnitReference(id, family) }]
      : [];
  });
}
