/**
 * Comparisons that tell whether a co-op host changed only the roster since the
 * last saved row: a seat, a doctor, a leave or a rank, which wait for a save
 * of the host. A co-op command rewrites the row, but in its roster only the
 * readiness of units and, after a hire, the recruit at the end.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignAuthoritativeState } from '@/types/campaign/CampaignSync';

import { projectAuthoritativeStateOntoCampaign } from '@/lib/campaign/coop/campaignMirrorProjection';
import { serializeRosterEntry } from '@/lib/campaign/persistence/rosterEntry';
import {
  deserializeCampaignBody,
  serializeCampaign,
} from '@/lib/campaign/persistence/serializeCampaign';
import { toCanonicalJson } from '@/utils/events/hashUtils';

import type { CampaignRosterState } from './campaignRosterStore.types';

import { matchesFlushedCopy } from './campaignFlushedCopy';
import { snapshotCampaignRoster } from './campaignRosterStore.helpers';

/** Whether two rosters of one campaign are the same, readiness of units apart. */
export function isSameRoster(
  one: CampaignRosterState,
  other: CampaignRosterState,
): boolean {
  const content = (roster: CampaignRosterState): string =>
    toCanonicalJson({
      ...snapshotCampaignRoster(roster.campaignId ?? '', roster),
      units: roster.units.map(({ readiness: _, ...unit }) => unit),
    });
  return content(one) === content(other);
}

/**
 * Keep local assignments when the saved roster only added recruits or
 * changed readiness. A recruit already on the page must match in full.
 */
export function withSavedRecruits(
  before: CampaignRosterState,
  saved: CampaignRosterState,
  mine: CampaignRosterState,
): CampaignRosterState | null {
  const known = new Set(before.pilots.map(({ pilotId }) => pilotId));
  const rest = saved.pilots.filter(({ pilotId }) => known.has(pilotId));
  if (!isSameRoster(before, { ...saved, pilots: rest })) return null;

  const pilots = [...mine.pilots];
  const byId = new Map(pilots.map((pilot) => [pilot.pilotId, pilot]));
  for (const recruit of saved.pilots) {
    if (known.has(recruit.pilotId)) continue;
    const existing = byId.get(recruit.pilotId);
    if (!existing) {
      pilots.push(recruit);
      byId.set(recruit.pilotId, recruit);
    } else if (
      toCanonicalJson(serializeRosterEntry(existing)) !==
      toCanonicalJson(serializeRosterEntry(recruit))
    )
      return null;
  }
  return { ...mine, pilots };
}

/** `mine` with the readiness `saved` has for each unit it also holds. */
export function withReadinessOf(
  saved: CampaignRosterState,
  mine: CampaignRosterState,
): Pick<
  CampaignRosterState,
  'units' | 'pilots' | 'missions' | 'activeMissionId' | 'missionCount'
> {
  const readiness = new Map(
    saved.units.map((unit) => [unit.unitId, unit.readiness]),
  );
  return {
    units: mine.units.map((unit) => ({
      ...unit,
      readiness: readiness.get(unit.unitId) ?? unit.readiness,
    })),
    pilots: mine.pilots,
    missions: mine.missions,
    activeMissionId: mine.activeMissionId,
    missionCount: mine.missionCount,
  };
}

/**
 * Whether the campaign is still the saved one, as it was read or with `shared`,
 * the state of the log last shown on it, and the roster holds the same units
 * and designs. Then an edit of the host has no other half: a trade, a refit, a
 * day or a correction also changes the campaign. Waiting battle results and the
 * limits of unchanged designs do not count, because a read settles its own.
 */
export function changedOnlyRoster(
  live: { readonly campaign: ICampaign; readonly roster: CampaignRosterState },
  saved: { readonly campaign: ICampaign; readonly roster: CampaignRosterState },
  shared: ICampaignAuthoritativeState | undefined,
): boolean {
  const designs = ({ units }: CampaignRosterState): string =>
    toCanonicalJson(
      units.map(({ readiness: _, pilotId: _p, crewIds: _c, ...unit }) => unit),
    );
  if (designs(live.roster) !== designs(saved.roster)) return false;
  const bodyOf = (campaign: ICampaign) =>
    serializeCampaign({
      ...campaign,
      updatedAt: saved.campaign.updatedAt,
      // A browser reload fills missing battle lists with empty ones.
      pendingBattleOutcomes: [],
      processedBattleIds: campaign.processedBattleIds ?? [],
      unitMaxStates: undefined,
    });
  // The row went through this round trip, which fills in defaults.
  const shown = deserializeCampaignBody(bodyOf(live.campaign));
  return [
    saved.campaign,
    projectAuthoritativeStateOntoCampaign(
      saved.campaign,
      saved.campaign.id,
      shared,
    ),
  ].some(
    (campaign) =>
      campaign && matchesFlushedCopy(shown, undefined, bodyOf(campaign)),
  );
}
