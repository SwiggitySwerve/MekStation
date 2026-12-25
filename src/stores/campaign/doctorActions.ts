/** What a doctor buys with their experience. */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import {
  ALL_EDGE,
  DOCTOR_ABILITIES,
  doctorAbilityCost,
  doctorAbilityRefusal,
  type DoctorAbilityId,
  edgeCost,
  isFullTimeDoctor,
  MAXIMUM_EDGE,
} from '@/lib/campaign/medical/doctorAbilities';
import { isRosterPilotSalaryEligible } from '@/lib/campaign/personnel/statusRules';
import { isDoctor } from '@/lib/campaign/personnel/supportSkills';

import type { ICommandActionResult } from './campaignCommandActions';

import {
  changePerson,
  type IPersonnelContext,
  type ITrainingPrice,
  payFromRecord,
  priceTerms,
} from './campaignPersonnelActions';

type Patch = Partial<ICampaignRosterEntry>;

/** Take the price off a doctor's roster entry and give them what it buys. */
function buy(
  pilotId: string,
  offer: (
    entry: ICampaignRosterEntry,
    context: IPersonnelContext,
  ) => { readonly cost: number; readonly gain: Patch } | string,
): ICommandActionResult {
  return changePerson(pilotId, (entry, context) => {
    if (!isRosterPilotSalaryEligible(entry))
      return 'They no longer serve here.';
    const offered = offer(entry, context);
    if (typeof offered === 'string') return offered;
    const { cost, gain } = offered;
    return entry.xp < cost
      ? `They need ${cost} experience and have ${entry.xp}.`
      : { ...gain, xp: entry.xp - cost };
  });
}

/**
 * Buy a point of Edge for anyone who treats patients. Someone with a pilot
 * record pays from it, by its server route.
 */
export async function buyEdge(pilotId: string): Promise<ICommandActionResult> {
  let record: ITrainingPrice | undefined;
  const result = buy(pilotId, (entry, { campaign, pilots }) => {
    const { edge = 0 } = entry;
    if (!isDoctor(entry))
      return 'Only someone who treats patients can buy this.';
    if (!campaign.options.useSupportEdge)
      return 'Edge For Doctors is off in the options.';
    if (edge >= MAXIMUM_EDGE) return ALL_EDGE;
    const cost = edgeCost(campaign.options);
    if (!pilots.has(pilotId)) return { cost, gain: { edge: edge + 1 } };
    record = {
      cost,
      route: 'buy-edge',
      request: { edge, campaign: priceTerms(campaign, entry) },
      gain: () => ({ edge: edge + 1 }),
      refused: 'Edge was not bought.',
    };
    return 'Paying from the pilot record.';
  });
  return record ? payFromRecord(pilotId, record) : result;
}

export const buyDoctorAbility = (
  pilotId: string,
  id: DoctorAbilityId,
): ICommandActionResult =>
  buy(pilotId, (entry, { campaign, pilots }) => {
    // Someone with a pilot record has their experience there, not here.
    if (!isFullTimeDoctor(entry) || pilots.has(pilotId))
      return 'Only a full-time doctor can buy this.';
    const ability = DOCTOR_ABILITIES.find((one) => one.id === id)!;
    return (
      doctorAbilityRefusal(entry, ability) ?? {
        cost: doctorAbilityCost(ability, campaign.options),
        gain: { doctorAbilities: [...(entry.doctorAbilities ?? []), id] },
      }
    );
  });
