/** What a doctor buys with the experience on their roster entry. */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import {
  DOCTOR_ABILITIES,
  doctorAbilityCost,
  doctorAbilityRefusal,
  type DoctorAbilityId,
  edgeCost,
  isFullTimeDoctor,
  MAXIMUM_EDGE,
} from '@/lib/campaign/medical/doctorAbilities';
import { isRosterPilotSalaryEligible } from '@/lib/campaign/personnel/statusRules';

import type { ICommandActionResult } from './campaignCommandActions';

import {
  changePerson,
  type IPersonnelContext,
} from './campaignPersonnelActions';

type Patch = Partial<ICampaignRosterEntry>;

/** Take the price off a doctor's experience and give them what it buys. */
function buy(
  pilotId: string,
  offer: (
    entry: ICampaignRosterEntry,
    context: IPersonnelContext,
  ) => { readonly cost: number; readonly gain: Patch } | string,
): ICommandActionResult {
  return changePerson(pilotId, (entry, context) => {
    // Someone with a pilot record has their experience there, not here.
    if (!isFullTimeDoctor(entry) || context.pilots.has(pilotId))
      return 'Only a full-time doctor can buy this.';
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

export const buyEdge = (pilotId: string): ICommandActionResult =>
  buy(pilotId, ({ edge = 0 }, { campaign }) => {
    if (!campaign.options.useSupportEdge)
      return 'Edge For Doctors is off in the options.';
    return edge >= MAXIMUM_EDGE
      ? 'They have all the Edge anyone can have.'
      : { cost: edgeCost(campaign.options), gain: { edge: edge + 1 } };
  });

export const buyDoctorAbility = (
  pilotId: string,
  id: DoctorAbilityId,
): ICommandActionResult =>
  buy(pilotId, (entry, { campaign }) => {
    const ability = DOCTOR_ABILITIES.find((one) => one.id === id)!;
    return (
      doctorAbilityRefusal(entry, ability) ?? {
        cost: doctorAbilityCost(ability, campaign.options),
        gain: { doctorAbilities: [...(entry.doctorAbilities ?? []), id] },
      }
    );
  });
