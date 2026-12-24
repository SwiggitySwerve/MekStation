/**
 * A game master's time jump as one campaign advance: the ordinary days, after
 * an ordinary departure when it has a destination, saved once with the jump's
 * record. It installs only what the game master accepted in the preview.
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IGmTimeCascadeProjectedEffect } from '@/types/interventions';

import { withTimeJumpRecord } from '@/lib/interventions/GmTimeCascadeProjection';
import {
  playedAsPreviewed,
  rosterChanges,
} from '@/lib/interventions/GmTimeJumpEffects';
import { buildStarmapTravelPreview } from '@/lib/starmap/starmapTravelPreview';

import type { ICampaignAdvance } from './campaignDayCompute';
import type { CampaignGet } from './useCampaignStore.types';

import { campaignDayStores } from './campaignDayStores';
import { journeyAdvance } from './campaignJourney';

/** The advance that plays the jump `effect` previewed from `campaign`. */
export function timeJumpAdvance(
  get: CampaignGet,
  campaign: ICampaign,
  effect: IGmTimeCascadeProjectedEffect,
): ICampaignAdvance {
  const systemId = effect.destinationSystemId;
  return {
    ...(systemId
      ? journeyAdvance(
          get,
          systemId,
          buildStarmapTravelPreview(campaign, systemId, campaignDayStores),
        )
      : {}),
    days: effect.days,
    name: 'time jump',
    settle: (days, { rosterPilots, appliedRosterPilots }) => {
      const last = days[days.length - 1];
      const people = rosterChanges(
        campaign.id,
        rosterPilots,
        appliedRosterPilots,
      );
      const events = days.flatMap((day) => day.events);
      if (!playedAsPreviewed(effect, last.campaign, events, people)) {
        throw new Error(
          'the campaign changed since the preview, so generate it again',
        );
      }
      return [
        ...days.slice(0, -1),
        { ...last, campaign: withTimeJumpRecord(last.campaign, effect) },
      ];
    },
  };
}
