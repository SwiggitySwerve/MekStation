/**
 * Shared-campaign session rows: each participant and force claim belongs
 * to a recorded session, and each claim names a force and mission that
 * the campaign envelope holds. Grant and seat credentials are not read.
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import { type ICampaignIndex } from './campaignLinks';
import { type SqliteLinkCollector } from './sqliteLinkCollector';
import { type SqliteLinkReader, text } from './sqliteLinkReader';
import { SqliteLinkKind } from './sqliteLinkTypes';

export function scanSessions(
  reader: SqliteLinkReader,
  campaigns: ICampaignIndex,
  out: SqliteLinkCollector,
): void {
  const sessions = reader.table('campaign_session').rows;
  const sessionKey = (campaignId: string | null, sessionId: string | null) =>
    JSON.stringify([campaignId, sessionId]);
  const recorded = new Map(
    sessions.map((row) => [
      sessionKey(text(row.cells.campaign_id), text(row.cells.session_id)),
      row.ref,
    ]),
  );
  for (const table of [
    'campaign_session_participant',
    'campaign_session_force_claim',
  ]) {
    for (const row of reader.table(table).rows) {
      const campaignId = text(row.cells.campaign_id);
      const sessionId = text(row.cells.session_id) ?? '';
      const session = recorded.get(sessionKey(campaignId, sessionId));
      out.link({
        kind: SqliteLinkKind.SessionToCampaignSession,
        from: row.ref,
        field: 'campaign_id+session_id',
        targetId: sessionId,
        targets: session ? [session] : [],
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
      out.link({
        kind: SqliteLinkKind.ForceClaimToMission,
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
