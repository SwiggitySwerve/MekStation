/** What a game master's time jump did to the people, and whether it still would. */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IDayEvent } from '@/types/campaign/DayEvent';
import type {
  IGmTimeCascadeExternalEffectProjection,
  IGmTimeCascadeProjectedEffect,
} from '@/types/interventions';

import { PILOT_STATUS_WORDS } from '@/lib/campaign/personnel/statusRules';

/** The roster numbers a day can change, as the preview names them. */
const PERSON_NUMBERS = [
  ['recoveryTime', 'recovery days'],
  ['wounds', 'wounds'],
  ['xp', 'XP'],
  ['campaignKills', 'kills'],
  ['campaignMissions', 'missions'],
  ['loyalty', 'loyalty'],
  ['fatigue', 'fatigue'],
] as const;

/** One line for each person `after` differs from `before` in. */
export function rosterChanges(
  campaignId: string,
  before: readonly ICampaignRosterEntry[],
  after: readonly ICampaignRosterEntry[],
): readonly IGmTimeCascadeExternalEffectProjection[] {
  const earlier = new Map(before.map((entry) => [entry.pilotId, entry]));
  return after.flatMap((entry) => {
    const old = earlier.get(entry.pilotId);
    if (!old || old === entry) return [];
    const changes = [
      ...(old.status === entry.status
        ? []
        : [
            `${PILOT_STATUS_WORDS[old.status]} -> ${PILOT_STATUS_WORDS[entry.status]}`,
          ]),
      ...PERSON_NUMBERS.filter(
        ([field]) => (old[field] ?? 0) !== (entry[field] ?? 0),
      ).map(
        ([field, label]) =>
          `${label} ${old[field] ?? 0} -> ${entry[field] ?? 0}`,
      ),
      ...injuryChange(old, entry),
    ];
    return changes.length === 0
      ? []
      : [
          {
            ref: `campaign:${campaignId}:roster:${entry.pilotId}`,
            summary: `${entry.pilotName}: ${changes.join(', ')}`,
          },
        ];
  });
}

function injuryChange(
  before: ICampaignRosterEntry,
  after: ICampaignRosterEntry,
): readonly string[] {
  const from = before.injuries?.length ?? 0;
  const to = after.injuries?.length ?? 0;
  return from === to ? [] : [`injuries ${from} -> ${to}`];
}

/** Everything the preview showed of the days, as one comparable text. */
function shown(
  campaign: ICampaign,
  events: readonly IDayEvent[],
  people: readonly IGmTimeCascadeExternalEffectProjection[],
): string {
  return JSON.stringify([
    campaign.currentDate.toISOString(),
    campaign.currentSystemId ?? null,
    campaign.finances.balance.centsValue,
    events.map(({ type, description }) => [type, description]),
    people.map(({ ref, summary }) => [ref, summary]),
  ]);
}

/**
 * Whether the days as they were just played did exactly what the game master
 * saw in `effect` before accepting it.
 */
export function playedAsPreviewed(
  effect: IGmTimeCascadeProjectedEffect,
  campaign: ICampaign,
  events: readonly IDayEvent[],
  people: readonly IGmTimeCascadeExternalEffectProjection[],
): boolean {
  return (
    effect.afterCampaign !== undefined &&
    shown(
      effect.afterCampaign,
      effect.generatedEvents,
      effect.externalEffects,
    ) === shown(campaign, events, people)
  );
}
