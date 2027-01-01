/**
 * Whole-unit salvage enrollment rules and coordinator.
 * A mercenary award with recorded recovery facts may enroll once into its
 * bound campaign. Identity conflicts, incomplete provenance and guest writes
 * refuse before mutation. The campaign owner commits roster, force and damage
 * through one save boundary; a repeated acceptance never resets later damage.
 * The wreck joins with everything its lost locations held gone and with repair
 * orders for all of its damage, as a unit back from a battle has.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ISalvageCandidate } from '@/types/campaign/Salvage';

import { projectCampaignInventory } from '@/lib/campaign/inventory/projectCampaignInventory';
import { resolveUnitMaxState } from '@/lib/campaign/maxState/unitMaxStateResolver';
import { withPartsLostIn } from '@/lib/campaign/repair/damagedParts';
import { buildTicketsFromUnitState } from '@/lib/campaign/repair/repairQueueBuilder';
import { isSalvageUnitEnrolled } from '@/lib/campaign/salvage/salvageAcceptance';
import { validateSalvageUnitRecovery } from '@/lib/campaign/salvage/salvageUnitRecovery';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { deriveRosterReadiness } from '@/types/campaign/RosterUnitProjection';
import { parseUnitReference } from '@/types/unit/UnitIndex';

import type { ICommandActionResult } from './campaignCommandActions';

import { ensureCampaignUnitMaxStates } from './campaignUnitMaxStates';
import { useCampaignRosterStore } from './useCampaignRosterStore';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

export type ISalvageEnrollmentResult = ICommandActionResult;

export async function enrollSalvageUnit(
  campaign: ICampaign,
  candidate: ISalvageCandidate,
  updates: Partial<ICampaign>,
): Promise<ISalvageEnrollmentResult> {
  const refuse = (reason: string): ISalvageEnrollmentResult => ({
    applied: false,
    reason,
  });
  const roster = useCampaignRosterStore.getState();
  if (roster.campaignId !== campaign.id)
    return refuse('The roster belongs to another campaign.');
  if (campaign.coopSession?.mode === 'guest')
    return refuse('Only the campaign host may accept salvage.');
  const entitled = Object.values(campaign.salvageAllocations ?? {}).some(
    (allocation) =>
      allocation.pool.battleId === candidate.destroyedFromBattle &&
      allocation.mercenaryAward.side === 'mercenary' &&
      allocation.mercenaryAward.candidates.includes(candidate),
  );
  if (
    !entitled ||
    !['mercenary', 'auction-mercenary'].includes(candidate.disposition)
  )
    return refuse('This salvage is not awarded to the mercenary company.');
  const root = campaign.forces.get(campaign.rootForceId);
  if (!root) return refuse('The campaign root force is missing.');
  const recovery = candidate.recovery;
  if (!recovery)
    return refuse(
      'Salvage has no recorded design reference or recovered damage.',
    );
  if (!candidate.designation?.trim())
    return refuse('Salvage has no recorded designation.');
  const existing = roster.units.find(
    (unit) => unit.unitId === candidate.unitId,
  );
  const preliminary = validateSalvageUnitRecovery(
    candidate,
    existing?.unitSource === 'canonical' &&
      existing.unitRef === recovery.unitRef
      ? existing.unitRef
      : undefined,
  );
  if (
    preliminary.kind === 'refused' &&
    (recovery.unitSource !== undefined || existing)
  )
    return refuse(preliminary.reason);
  if (existing) {
    const sameSource =
      existing.unitSource === recovery.unitSource ||
      (recovery.unitSource === undefined &&
        existing.unitSource === 'canonical');
    if (
      existing.unitRef === recovery.unitRef &&
      sameSource &&
      existing.sourceVersion === recovery.sourceVersion &&
      root.unitIds.includes(candidate.unitId) &&
      campaign.unitCombatStates[candidate.unitId] &&
      ['awarded', 'accepted'].includes(candidate.status)
    )
      return { applied: true };
    return refuse(
      'This unit identity is already enrolled with conflicting provenance or force membership.',
    );
  }
  if (isSalvageUnitEnrolled(campaign, candidate))
    return refuse(
      'This unit already belongs to a force without matching roster enrollment.',
    );
  try {
    const historical =
      recovery.unitSource === 'custom' && recovery.sourceVersion !== undefined
        ? await customUnitApiService.getVersion(
            recovery.unitRef,
            recovery.sourceVersion,
          )
        : null;
    const reference = parseUnitReference(recovery.unitRef);
    const canonical =
      recovery.unitSource === 'custom'
        ? undefined
        : (
            await getCanonicalUnitService().getIndex({
              family: reference.family,
              strict: true,
            })
          ).find((entry) => entry.id === reference.id);
    const design =
      recovery.unitSource === 'custom' ? historical?.data : canonical;
    if (
      !design ||
      (recovery.unitSource === 'custom' && design.id !== recovery.unitRef) ||
      !design.variant?.trim() ||
      (historical && historical.version !== recovery.sourceVersion)
    )
      return refuse(
        'The recorded salvage design or historical version could not be resolved.',
      );
    const validated = validateSalvageUnitRecovery(
      candidate,
      canonical ? recovery.unitRef : undefined,
    );
    if (validated.kind === 'refused') return refuse(validated.reason);
    const { combatState, ...identity } = validated.recovery;
    const battleId = candidate.destroyedFromBattle;
    const limits = await resolveUnitMaxState({
      ...identity,
      unitId: candidate.unitId,
    });
    const state = withPartsLostIn(
      combatState,
      combatState.destroyedLocations,
      limits ?? undefined,
      battleId,
    );
    const orders = limits
      ? buildTicketsFromUnitState({
          state,
          maxState: limits,
          matchId: battleId,
          createdAt: campaign.currentDate.toISOString(),
        })
      : [];
    const forces = new Map(campaign.forces);
    forces.set(root.id, {
      ...root,
      unitIds: [...root.unitIds, candidate.unitId],
      updatedAt: new Date().toISOString(),
    });
    const joined: Partial<ICampaign> = {
      ...updates,
      forces,
      unitCombatStates: {
        ...campaign.unitCombatStates,
        [candidate.unitId]: state,
      },
      ...(orders.length > 0 && {
        repairQueue: [...(campaign.repairQueue ?? []), ...orders],
      }),
    };
    const result = await getCampaignStore()
      .getState()
      .commitRosterEnrollment(
        campaign,
        {
          unitId: candidate.unitId,
          unitRef: identity.unitRef,
          unitSource: identity.unitSource,
          ...(identity.sourceVersion !== undefined
            ? { sourceVersion: identity.sourceVersion }
            : {}),
          unitName: candidate.designation,
          chassisVariant: design.variant,
          readiness: !combatState.combatReady
            ? 'Destroyed'
            : candidate.finalStatus === 'intact' ||
                candidate.finalStatus === 'ejected'
              ? deriveRosterReadiness(combatState)
              : 'Damaged',
        },
        {
          ...joined,
          // The bays show the accepted wreck and its orders at once.
          campaignInventory: projectCampaignInventory(
            { ...campaign, ...joined },
            roster.pilots,
            new Date().toISOString(),
          ),
        } as Partial<ICampaign>,
      );
    if (!result?.committed)
      return refuse(result?.reason ?? 'The campaign is no longer loaded.');
    // The server now stores the unit, so its armor and structure can be read.
    await ensureCampaignUnitMaxStates(campaign.id);
    return { applied: true };
  } catch (error) {
    return refuse(
      error instanceof Error ? error.message : 'Salvage recovery failed.',
    );
  }
}
