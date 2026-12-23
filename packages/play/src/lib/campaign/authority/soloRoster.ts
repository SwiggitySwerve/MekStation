/** @spec openspec/specs/campaign-authority/spec.md
 * @spec openspec/specs/campaign-combat-loop/spec.md
 */
import type {
  SerializedCampaignBody,
  SerializedCampaignRosterState,
} from '@/types/campaign/SerializedCampaign';
import type { IPilot } from '@/types/pilot';

import { isBattleOutcomeApplied } from '../processors/planBattleOutcome';

export function hasForeignCareer(pilot: IPilot, campaignId: string): boolean {
  return !!pilot.battleRecords?.some((row) => row.campaignId !== campaignId);
}

export function soloRoster(
  body: SerializedCampaignBody,
): SerializedCampaignRosterState {
  const roster = body.rosterProjection;
  if (!roster || roster.campaignId !== body.id)
    throw new Error('Missing campaign roster');
  const { units, pilots } = roster;
  if (
    new Set(units.map((u) => u.unitId)).size !== units.length ||
    new Set(pilots.map((p) => p.pilotId)).size !== pilots.length
  )
    throw new Error('Ambiguous campaign roster');
  return roster;
}

/** A review already fixes deployment inputs, even before its battle starts. */
export function betweenSoloMissions(
  body: SerializedCampaignBody,
  hasOperation: boolean,
): boolean {
  const roster = body.rosterProjection;
  return (
    !!roster &&
    !hasOperation &&
    roster.activeMissionId === null &&
    !roster.missions.some((m) => m.result === 'pending') &&
    !body.pendingBattleOutcomes?.some(
      (outcome) => !isBattleOutcomeApplied(body, outcome.matchId),
    )
  );
}
