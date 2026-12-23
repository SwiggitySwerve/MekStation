/**
 * Hosted matches joined back to the campaign store: the campaign, the
 * shared session and the mission a co-op match was launched for, and the
 * encounter its configuration names.
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { MultiplayerEntityIdSchema } from '@/types/multiplayer/MultiplayerEntityId';

import type { CampaignSessionLookup } from './sessionLinks';

import { type ICampaignIndex } from './campaignLinks';
import { type SqliteLinkCollector } from './sqliteLinkCollector';
import { type ISqliteLinkRow, type SqliteLinkReader } from './sqliteLinkReader';
import { SqliteLinkKind } from './sqliteLinkTypes';

export interface IHostedMatch {
  readonly row: ISqliteLinkRow;
  readonly meta: IMatchMeta;
  readonly campaignIds: ReadonlySet<string>;
}

/**
 * Read bindings in delivery order, including any registered state.
 * Retain conflicting IDs but never use an arbitrary payload as an ID.
 */
export function hostedCampaignIds(
  meta: IMatchMeta,
  invalid: () => void,
): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const binding of [
    meta.coopMission,
    meta.coopCampaign,
    meta.coopCampaign?.state,
  ]) {
    if (binding === undefined) continue;
    const id = binding?.campaignId;
    const parsed = MultiplayerEntityIdSchema.safeParse(id);
    if (!parsed.success || parsed.data !== id) invalid();
    else ids.add(id);
  }
  return ids;
}

export function linkHostedMatches(
  metas: ReadonlyMap<string, IHostedMatch>,
  campaign: SqliteLinkReader | null,
  campaigns: ICampaignIndex,
  encounters: ReadonlyMap<string, readonly ISqliteLinkRow[]>,
  session: CampaignSessionLookup,
  out: SqliteLinkCollector,
): void {
  for (const { row, meta, campaignIds } of metas.values()) {
    const checked = campaign !== null;
    for (const campaignId of campaignIds) {
      const owner = campaigns.parsed.get(campaignId);
      out.link({
        kind: SqliteLinkKind.MatchToCampaign,
        from: row.ref,
        field: 'meta_json.coopMission|coopCampaign.campaignId',
        targetId: campaignId,
        targets: owner ? [owner.row.ref] : [],
        required: true,
        checked,
      });
    }
    const mission = meta.coopMission;
    if (!mission || !campaignIds.has(mission.campaignId)) continue;
    const { campaignId } = mission;
    const owner = campaigns.parsed.get(campaignId);
    out.link({
      kind: SqliteLinkKind.MatchToCampaignSession,
      from: row.ref,
      field: 'meta_json.coopMission.sessionId',
      targetId: mission.sessionId,
      ...session(campaignId, mission.sessionId),
      required: true,
    });
    out.link({
      kind: SqliteLinkKind.MatchToMission,
      from: row.ref,
      field: 'meta_json.coopMission.missionId',
      targetId: mission.missionId,
      targets: owner?.identity.missionIds.includes(mission.missionId)
        ? [owner.row.ref]
        : [],
      required: true,
      checked,
    });
    const encounterId = meta.config?.encounterId;
    if (encounterId)
      out.link({
        kind: SqliteLinkKind.MatchToEncounter,
        from: row.ref,
        field: 'meta_json.config.encounterId',
        targetId: encounterId,
        targets: (encounters.get(encounterId) ?? []).map(
          (target) => target.ref,
        ),
        required: false,
        checked,
      });
  }
}
