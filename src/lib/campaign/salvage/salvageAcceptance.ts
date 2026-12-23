/** Player acceptance of allocated salvage; eligibility belongs to the engine. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ISalvageBayItem } from '@/types/campaign/CampaignInventory';
import type {
  ISalvageAllocation,
  ISalvageCandidate,
} from '@/types/campaign/Salvage';

interface IBoundSalvageRoster {
  readonly campaignId: string | null;
  readonly units: readonly { readonly unitId: string }[];
}

/**
 * One enrollment predicate for display and decisions. Force membership survives
 * reload without the child roster store; a bound roster also protects partial
 * holdings from decline. This is custody evidence, not provenance validation.
 */
export function isSalvageUnitEnrolled(
  campaign: Pick<ICampaign, 'id' | 'forces'>,
  candidate: Pick<ISalvageCandidate, 'source' | 'unitId'>,
  roster?: IBoundSalvageRoster,
): boolean {
  if (candidate.source !== 'unit') return false;
  return (
    Array.from(campaign.forces.values()).some((force) =>
      force.unitIds.includes(candidate.unitId),
    ) ||
    (roster?.campaignId === campaign.id &&
      roster.units.some((unit) => unit.unitId === candidate.unitId))
  );
}

/** One row of the salvage bay: a candidate awarded to the player's company. */
export interface ISalvageBayEntry {
  readonly itemId: string;
  readonly allocationId: string;
  readonly candidate: ISalvageCandidate;
}

/**
 * Every candidate awarded to the company, with the id its bay row and its
 * decision share. A wreck can lose two of one part, and enemy unit ids repeat
 * between battles, so a repeated part id is numbered from its second use.
 * Whole units keep their id: it is also the unit's identity once enrolled.
 */
export function salvageBayEntries(
  allocations: Readonly<Record<string, ISalvageAllocation>> | undefined,
): readonly ISalvageBayEntry[] {
  const uses = new Map<string, number>();
  return Object.entries(allocations ?? {}).flatMap(
    ([allocationId, allocation]) =>
      allocation.mercenaryAward.candidates.map((candidate) => {
        const id = candidate.partId ?? candidate.unitId;
        if (candidate.source === 'unit')
          return { itemId: id, allocationId, candidate };
        const use = (uses.get(id) ?? 0) + 1;
        uses.set(id, use);
        return {
          itemId: use === 1 ? id : `${id}#${use}`,
          allocationId,
          candidate,
        };
      }),
  );
}

/** The stores lot an accepted part becomes. */
export function salvageLotId({
  itemId,
  candidate,
}: Pick<ISalvageBayEntry, 'itemId' | 'candidate'>): string {
  return `salvage-${candidate.destroyedFromBattle}-${itemId}`;
}

/** An award still needs the player's acceptance (D6), for units and parts. */
export function salvageAcceptanceStatus(
  campaign: Pick<ICampaign, 'id' | 'forces' | 'partsInventory'>,
  entry: Pick<ISalvageBayEntry, 'itemId' | 'candidate'>,
): ISalvageBayItem['status'] {
  const { candidate } = entry;
  if (isSalvageUnitEnrolled(campaign, candidate)) return 'accepted';
  if (candidate.status === 'declined') return 'declined';
  if (candidate.source === 'unit') return 'pending';
  // Older saves left an accepted part `awarded`; its lot shows it was taken.
  const lotId = salvageLotId(entry);
  return candidate.status === 'accepted' ||
    campaign.partsInventory?.some((lot) => lot.inventoryId === lotId)
    ? 'accepted'
    : 'pending';
}
