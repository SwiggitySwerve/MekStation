/** What the screens show of captured people on either side. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type {
  ICapturedPeopleView,
  IPrisonersView,
} from '@/types/campaign/Prisoner';

import {
  prisonerCapacity,
  prisonerPlaces,
  prisonerWounds,
  type IPrisonerGuards,
} from './capacity';
import { captiveValue, isContractOver, openCaptiveOffer } from './captives';
import { guardedPrisoners, isBondsman } from './fate';

/** Our people in enemy hands; undefined when there are none. */
export function capturedPeopleView(
  campaign: ICampaign,
  roster: readonly ICampaignRosterEntry[],
): ICapturedPeopleView | undefined {
  const { capturedPeople } = campaign;
  const offer = openCaptiveOffer(campaign);
  if (!capturedPeople?.length) return undefined;
  return {
    people: capturedPeople.map((captive) => {
      const { contractId: _contract, ...person } = captive;
      return {
        ...person,
        name:
          roster.find(({ pilotId }) => pilotId === captive.pilotId)
            ?.pilotName ?? 'Unknown',
        asked: !!offer?.pilotIds.includes(captive.pilotId),
        ...(isContractOver(campaign, captive) && {
          buyBackPrice: captiveValue([captive.pilotId], roster),
        }),
      };
    }),
    ...(offer && { offer }),
  };
}

/** The prisoners and bondsmen; undefined when there are none. */
export function prisonersView(
  campaign: ICampaign,
  roster: IPrisonerGuards,
): IPrisonersView | undefined {
  const { prisoners, prisonerRansomOffer: offer, currentDate } = campaign;
  if (!prisoners?.length) return undefined;
  return {
    prisoners: prisoners.map((one) => ({
      id: one.id,
      name: one.name,
      faction: one.faction,
      gunnery: one.gunnery,
      piloting: one.piloting,
      capturedOn: one.capturedOn,
      willingToDefect: one.willingToDefect,
      bondsmanFrom: one.bondsmanFrom,
      woundsLeft: prisonerWounds(one, campaign.options, currentDate),
      bondsman: isBondsman(one, currentDate),
      asked: !!offer?.prisonerIds.includes(one.id),
    })),
    ...(offer && { offer }),
    guarded: guardedPrisoners(campaign).length,
    places: prisonerPlaces(campaign),
    ...(campaign.options.usePrisonerEvents !== false && {
      capacity: prisonerCapacity(campaign, roster),
    }),
  };
}
