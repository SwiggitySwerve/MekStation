/**
 * Every seat and force claim belongs to a recorded session. A force claim
 * records either creation-time ownership or a mission in the campaign.
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import {
  CAMPAIGN_CREATION_MISSION_ID,
  TACTICAL_SLOT_PLACEHOLDERS,
} from '@/lib/campaign/authority/campaignCreationCheckpoint';

import type { IHostedMatch } from './hostedMatchLinks';

import { type ICampaignIndex } from './campaignLinks';
import {
  indexBy,
  type ILinkRequest,
  type SqliteLinkCollector,
} from './sqliteLinkCollector';
import { type SqliteLinkReader, text } from './sqliteLinkReader';
import {
  SqliteLinkFindingCode,
  SqliteLinkKind,
  SqliteLinkSeverity,
} from './sqliteLinkTypes';

export type CampaignSessionLookup = (
  campaignId: string | null,
  sessionId: string,
) => Pick<ILinkRequest, 'targets' | 'checked'>;

const sessionKey = (campaignId: string | null, sessionId: string | null) =>
  JSON.stringify([campaignId, sessionId]);

/** Resolve seats, force claims, hosted missions and encounter links alike. */
export function campaignSessionLookup(
  campaign: SqliteLinkReader | null,
  matches: SqliteLinkReader | null,
  metas: ReadonlyMap<string, IHostedMatch>,
): CampaignSessionLookup {
  const recorded = indexBy(
    campaign?.table('campaign_session').rows ?? [],
    (row) =>
      sessionKey(text(row.cells.campaign_id), text(row.cells.session_id)),
  );
  return (campaignId, sessionId) => {
    const rows = recorded.get(sessionKey(campaignId, sessionId));
    if (rows) return { targets: rows.map((row) => row.ref) };
    if (!campaign || !matches) return { targets: [], checked: false };
    // Registration assigns the match ID as the session ID. The readiness
    // row need not exist until the first revision or branch change.
    const host = metas.get(sessionId);
    const registered =
      host &&
      campaignId !== null &&
      host.meta.matchId === sessionId &&
      host.meta.coopCampaign?.campaignId === campaignId &&
      host.campaignIds.has(campaignId);
    return { targets: registered ? [host.row.ref] : [] };
  };
}

export function scanSessions(
  reader: SqliteLinkReader,
  campaigns: ICampaignIndex,
  session: CampaignSessionLookup,
  out: SqliteLinkCollector,
): void {
  // The checkpoint binds the GM before issuing slot claims. A later
  // revocation keeps that binding as historical evidence.
  const gmSessions = new Set(
    reader
      .table('campaign_session_participant')
      .rows.filter((row) => row.cells.seat === 'gm')
      .map((row) =>
        sessionKey(text(row.cells.campaign_id), text(row.cells.session_id)),
      ),
  );
  for (const table of [
    'campaign_session_participant',
    'campaign_session_force_claim',
  ]) {
    for (const row of reader.table(table).rows) {
      const campaignId = text(row.cells.campaign_id);
      const sessionId = text(row.cells.session_id) ?? '';
      out.link({
        kind: SqliteLinkKind.SessionToCampaignSession,
        from: row.ref,
        field: 'campaign_id+session_id',
        targetId: sessionId,
        ...session(campaignId, sessionId),
        required: true,
      });
      if (table !== 'campaign_session_force_claim') continue;
      const owner =
        campaignId === null ? undefined : campaigns.parsed.get(campaignId);
      const forceId = text(row.cells.force_id) ?? '';
      const missionId = text(row.cells.mission_id) ?? '';
      out.link({
        kind: SqliteLinkKind.ForceClaimToForce,
        from: row.ref,
        field: 'force_id',
        targetId: forceId,
        targets: owner?.identity.forceIds.includes(forceId)
          ? [owner.row.ref]
          : [],
        required: true,
      });
      const creation = missionId === CAMPAIGN_CREATION_MISSION_ID;
      const mission = owner?.identity.missionIds.includes(missionId);
      if (creation && mission && owner) {
        out.finding(
          SqliteLinkFindingCode.AmbiguousReference,
          SqliteLinkSeverity.Ambiguous,
          [row.ref, owner.row.ref],
          'A campaign mission uses the reserved creation claim ID',
        );
      }
      const valid = creation
        ? TACTICAL_SLOT_PLACEHOLDERS.includes(
            text(row.cells.participant_id) ?? '',
          ) && gmSessions.has(sessionKey(campaignId, sessionId))
        : mission;
      out.link({
        kind: creation
          ? SqliteLinkKind.ForceClaimToCreation
          : SqliteLinkKind.ForceClaimToMission,
        from: row.ref,
        field: 'mission_id',
        targetId: missionId,
        targets: owner && valid ? [owner.row.ref] : [],
        required: true,
      });
    }
  }
  for (const row of reader.table('solo_encounter_sources').rows) {
    const owner = campaigns.parsed.get(text(row.cells.campaign_id) ?? '');
    const missionId = text(row.cells.mission_id) ?? '';
    out.link({
      kind: SqliteLinkKind.EncounterSourceToMission,
      from: row.ref,
      field: 'mission_id',
      targetId: missionId,
      targets: owner?.identity.missionIds.includes(missionId)
        ? [owner.row.ref]
        : [],
      required: true,
    });
  }
}
