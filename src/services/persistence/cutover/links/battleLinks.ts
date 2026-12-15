/**
 * Battles across both stores, keyed by match id: hosted matches and their
 * terminal outcome outbox, the campaign outcome inbox, local match logs,
 * solo battles with their settlement receipts, and every campaign that
 * lists the battle as pending, processed or manifested. Hosted matches
 * are joined back to campaigns, sessions, missions and encounters, and
 * each encounter launch record (an ordinary opening or a hosted link) is
 * attached to the battle it launched.
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { isBattleOutcomeApplied } from '@/lib/campaign/processors/planBattleOutcome';
import { settlementReceiptSchema } from '@/types/campaign/SoloSettlement';

import { type ICampaignIndex } from './campaignLinks';
import {
  attachEncounterLaunches,
  reportLaunchOverlaps,
  scanEncounterLaunches,
} from './encounterLinks';
import { type IHostedMatch, linkHostedMatches } from './hostedMatchLinks';
import { indexBy, type SqliteLinkCollector } from './sqliteLinkCollector';
import {
  integer,
  parseJsonObject as parse,
  type SqliteLinkReader,
  text,
  textSha256,
} from './sqliteLinkReader';
import {
  type IBattleIdentity,
  type ISqliteRecordRef,
  SqliteLinkFindingCode,
  SqliteLinkKind,
  SqliteLinkSeverity,
} from './sqliteLinkTypes';

type Mutable<T> = {
  -readonly [K in keyof T]: T[K] extends readonly (infer U)[] ? U[] : T[K];
};

export function scanBattles(
  campaign: SqliteLinkReader | null,
  matches: SqliteLinkReader | null,
  campaigns: ICampaignIndex,
  out: SqliteLinkCollector,
): IBattleIdentity[] {
  const battles = new Map<string, Mutable<IBattleIdentity>>();
  const battle = (matchId: string) => {
    let entry = battles.get(matchId);
    if (!entry) {
      entry = {
        matchId,
        hostedMatch: null,
        hostedStatus: null,
        hostedCampaignId: null,
        hostedSessionId: null,
        outbox: null,
        inbox: [],
        matchLog: null,
        soloBattle: null,
        receipt: null,
        encounterOpening: null,
        hostedEncounterLink: null,
        pendingIn: [],
        processedIn: [],
        manifestIn: [],
        encounterIds: [],
        campaignIds: [],
      };
      battles.set(matchId, entry);
    }
    return entry;
  };
  const unparseable = (ref: ISqliteRecordRef, what: string) =>
    out.finding(
      SqliteLinkFindingCode.UnparseableRecord,
      SqliteLinkSeverity.Unsupported,
      [ref],
      what,
    );
  const mismatch = (refs: ISqliteRecordRef[], what: string) =>
    out.finding(
      SqliteLinkFindingCode.IdentityMismatch,
      SqliteLinkSeverity.Conflict,
      refs,
      what,
    );
  const table = (reader: SqliteLinkReader | null, name: string) =>
    reader?.table(name).rows ?? [];

  // Hosted matches and their terminal outcome.
  const metas = new Map<string, IHostedMatch>();
  for (const row of table(matches, 'mp_matches')) {
    const matchId = text(row.cells.match_id) ?? '';
    const entry = battle(matchId);
    entry.hostedMatch = row.ref;
    entry.hostedStatus = text(row.cells.status);
    const meta = parse<IMatchMeta>(text(row.cells.meta_json));
    if (!meta) {
      unparseable(row.ref, `hosted match ${matchId}: metadata is not JSON`);
      continue;
    }
    if (meta.matchId !== matchId)
      mismatch(
        [row.ref],
        `hosted match ${matchId}: metadata names match ${String(meta.matchId)}`,
      );
    // Each co-op record must identify a campaign. Keep both claims when
    // they disagree so the inventory can report the conflict and each
    // missing target. Never copy a malformed JSON value into the report.
    const campaignIds = new Set<string>();
    for (const binding of [meta.coopMission, meta.coopCampaign]) {
      if (binding === undefined) continue;
      const id = binding?.campaignId;
      if (typeof id !== 'string' || !id.trim()) {
        unparseable(row.ref, `hosted match ${matchId}: invalid campaign id`);
        continue;
      }
      campaignIds.add(id);
      // Preserve the mission-first lookup used by outcome delivery.
      entry.hostedCampaignId ??= id;
    }
    entry.hostedSessionId = meta.coopMission?.sessionId ?? null;
    if (meta.config?.encounterId)
      entry.encounterIds.push(meta.config.encounterId);
    metas.set(matchId, { row, meta, campaignIds });
  }
  const outboxByOutcome = indexBy(
    table(matches, 'mp_combat_outcome_outbox'),
    (row) => text(row.cells.outcome_id),
  );
  for (const row of table(matches, 'mp_combat_outcome_outbox')) {
    const matchId = text(row.cells.match_id) ?? '';
    const outcome = parse<{ matchId?: unknown }>(text(row.cells.outcome_json));
    if (!outcome)
      unparseable(row.ref, `outcome outbox ${matchId}: outcome is not JSON`);
    else if (outcome.matchId !== matchId)
      mismatch(
        [row.ref],
        `outcome outbox ${matchId}: outcome names match ${String(outcome.matchId)}`,
      );
    battle(matchId).outbox = {
      ref: row.ref,
      outcomeId: text(row.cells.outcome_id) ?? '',
      outcomeVersion: integer(row.cells.outcome_version) ?? 0,
      published: row.cells.published_at !== null,
      outcomeSha256: textSha256(row.cells.outcome_json),
    };
  }

  // Campaign-side records.
  for (const row of table(campaign, 'campaign_combat_outcome_inbox')) {
    const outcomeId = text(row.cells.outcome_id) ?? '';
    const version = integer(row.cells.outcome_version) ?? 0;
    const sent = outboxByOutcome.get(outcomeId) ?? [];
    out.link({
      kind: SqliteLinkKind.InboxToOutbox,
      from: row.ref,
      field: 'outcome_id',
      targetId: outcomeId,
      targets: sent.map((target) => target.ref),
      required: true,
      checked: matches !== null,
    });
    const matchId =
      sent.length === 1
        ? (text(sent[0].cells.match_id) ?? outcomeId)
        : outcomeId;
    if (sent.length === 1 && integer(sent[0].cells.outcome_version) !== version)
      out.finding(
        SqliteLinkFindingCode.OutcomeVersionConflict,
        SqliteLinkSeverity.Conflict,
        [row.ref, sent[0].ref],
        `outcome ${outcomeId}: the campaign accepted version ${version} but the match recorded version ${String(integer(sent[0].cells.outcome_version))}`,
      );
    battle(matchId).inbox.push({
      ref: row.ref,
      campaignId: text(row.cells.campaign_id) ?? '',
      outcomeVersion: version,
    });
  }
  for (const row of table(campaign, 'match_logs'))
    battle(text(row.cells.id) ?? '').matchLog = row.ref;
  const encounters = indexBy(table(campaign, 'encounters'), (row) =>
    text(row.cells.id),
  );
  const receipts = indexBy(table(campaign, 'solo_battle_receipts'), (row) =>
    text(row.cells.match_id),
  );
  for (const row of table(campaign, 'solo_battles')) {
    const matchId = text(row.cells.match_id) ?? '';
    const campaignId = text(row.cells.campaign_id) ?? '';
    const encounterId = text(row.cells.encounter_id) ?? '';
    const save = parse<{ digest?: unknown; events?: { gameId?: unknown }[] }>(
      text(row.cells.save),
    );
    if (!save)
      unparseable(row.ref, `solo battle ${matchId}: the save is not JSON`);
    else if (save.events?.[0]?.gameId !== matchId)
      mismatch(
        [row.ref],
        `solo battle ${matchId}: the saved events belong to another match`,
      );
    const saveDigest = typeof save?.digest === 'string' ? save.digest : null;
    const entry = battle(matchId);
    entry.soloBattle = { ref: row.ref, campaignId, encounterId, saveDigest };
    entry.encounterIds.push(encounterId);
    out.link({
      kind: SqliteLinkKind.SoloBattleToEncounter,
      from: row.ref,
      field: 'encounter_id',
      targetId: encounterId,
      targets: (encounters.get(encounterId) ?? []).map((target) => target.ref),
      required: false,
    });
    const record = campaigns.parsed.get(campaignId)?.record;
    const receipt = receipts.get(matchId)?.[0];
    if (
      record &&
      (receipt !== undefined) !== isBattleOutcomeApplied(record.body, matchId)
    )
      out.finding(
        SqliteLinkFindingCode.ReceiptDisagreesWithCampaign,
        SqliteLinkSeverity.Conflict,
        receipt ? [row.ref, receipt.ref] : [row.ref],
        `solo battle ${matchId}: campaign ${campaignId} ${receipt ? 'has not applied a battle with a receipt' : 'applied the battle without a receipt'}`,
      );
  }
  const soloByMatch = indexBy(table(campaign, 'solo_battles'), (row) =>
    text(row.cells.match_id),
  );
  for (const row of table(campaign, 'solo_battle_receipts')) {
    const matchId = text(row.cells.match_id) ?? '';
    const solo = soloByMatch.get(matchId) ?? [];
    battle(matchId).receipt = row.ref;
    out.link({
      kind: SqliteLinkKind.ReceiptToSoloBattle,
      from: row.ref,
      field: 'match_id',
      targetId: matchId,
      targets: solo.map((target) => target.ref),
      required: true,
    });
    const parsed = settlementReceiptSchema.safeParse(
      parse(text(row.cells.receipt)),
    );
    if (!parsed.success)
      unparseable(row.ref, `receipt ${matchId}: not a settlement receipt`);
    else if (
      parsed.data.matchId !== matchId ||
      parsed.data.campaignId !== text(row.cells.campaign_id)
    )
      mismatch(
        [row.ref],
        `receipt ${matchId}: the receipt names another campaign or match`,
      );
    const digest =
      solo.length === 1 ? battle(matchId).soloBattle?.saveDigest : undefined;
    if (
      solo.length === 1 &&
      (digest !== text(row.cells.battle_digest) ||
        text(solo[0].cells.campaign_id) !== text(row.cells.campaign_id))
    )
      out.finding(
        SqliteLinkFindingCode.ReceiptDigestMismatch,
        SqliteLinkSeverity.Conflict,
        [row.ref, solo[0].ref],
        `receipt ${matchId}: the receipt was issued for another battle digest or campaign`,
      );
  }
  const launches = { campaign, matches, campaigns, encounters, metas };
  attachEncounterLaunches(scanEncounterLaunches(launches, out), battle);
  for (const { identity, record } of campaigns.parsed.values()) {
    const id = identity.campaignId;
    for (const matchId of identity.pendingOutcomeMatchIds)
      battle(matchId).pendingIn.push(id);
    for (const matchId of identity.processedBattleIds)
      battle(matchId).processedIn.push(id);
    for (const matchId of Object.keys(record?.body.battleUnitManifests ?? {}))
      battle(matchId).manifestIn.push(id);
  }

  // Every campaign mention of a battle, joined to its stored record.
  const primary = (matchId: string): ISqliteRecordRef[] => {
    const entry = battles.get(matchId);
    const ref =
      entry?.soloBattle?.ref ??
      entry?.hostedMatch ??
      entry?.matchLog ??
      entry?.outbox?.ref ??
      entry?.encounterOpening?.ref ??
      entry?.hostedEncounterLink?.ref;
    return ref ? [ref] : [];
  };
  for (const { row, identity, record } of campaigns.parsed.values()) {
    const mention = (field: string, matchId: string) =>
      out.link({
        kind: SqliteLinkKind.CampaignBattleToMatch,
        from: row.ref,
        field,
        targetId: matchId,
        targets: primary(matchId),
        required: false,
      });
    for (const matchId of new Set(identity.pendingOutcomeMatchIds))
      mention('payload.body.pendingBattleOutcomes[].matchId', matchId);
    for (const matchId of new Set(identity.processedBattleIds))
      mention('payload.body.processedBattleIds[]', matchId);
    for (const key of ['matchId', 'hostMatchId'] as const) {
      const matchId = identity.coopSession?.[key];
      if (matchId)
        out.link({
          kind: SqliteLinkKind.CampaignBattleToMatch,
          from: row.ref,
          field: `payload.body.coopSession.${key}`,
          targetId: matchId,
          targets: battles.get(matchId)?.hostedMatch
            ? [battles.get(matchId)!.hostedMatch!]
            : [],
          required: false,
          checked: matches !== null,
        });
    }
    for (const mission of record?.body.rosterProjection?.missions ?? []) {
      if (mission.encounterId)
        out.link({
          kind: SqliteLinkKind.RosterMissionToEncounter,
          from: row.ref,
          field: `payload.body.rosterProjection.missions[${mission.id}].encounterId`,
          targetId: mission.encounterId,
          targets: (encounters.get(mission.encounterId) ?? []).map(
            (target) => target.ref,
          ),
          required: false,
        });
      if (mission.gameSessionId)
        mention(
          `payload.body.rosterProjection.missions[${mission.id}].gameSessionId`,
          mission.gameSessionId,
        );
    }
  }
  for (const row of table(campaign, 'encounters')) {
    const matchId = text(row.cells.game_session_id);
    if (matchId)
      out.link({
        kind: SqliteLinkKind.EncounterToMatch,
        from: row.ref,
        field: 'game_session_id',
        targetId: matchId,
        targets: primary(matchId),
        required: false,
      });
  }
  for (const row of table(campaign, 'pilot_missions')) {
    const matchId = text(row.cells.game_id) ?? '';
    out.link({
      kind: SqliteLinkKind.PilotMissionToMatch,
      from: row.ref,
      field: 'game_id',
      targetId: matchId,
      targets: primary(matchId),
      required: false,
    });
  }

  linkHostedMatches(metas, campaign, campaigns, encounters, out);

  return [...battles.values()]
    .map((entry) => {
      entry.campaignIds = [
        ...new Set(
          [
            entry.soloBattle?.campaignId,
            ...(metas.get(entry.matchId)?.campaignIds ?? []),
            entry.encounterOpening?.campaignId,
            entry.hostedEncounterLink?.campaignId,
            ...entry.inbox.map((item) => item.campaignId),
            ...entry.pendingIn,
            ...entry.processedIn,
            ...entry.manifestIn,
          ].filter((id): id is string => !!id),
        ),
      ].sort();
      for (const list of [
        entry.pendingIn,
        entry.processedIn,
        entry.manifestIn,
        entry.encounterIds,
      ])
        list.sort();
      const refs = [
        entry.soloBattle?.ref,
        entry.hostedMatch,
        entry.outbox?.ref,
        ...entry.inbox.map((item) => item.ref),
        entry.encounterOpening?.ref,
        entry.hostedEncounterLink?.ref,
      ].filter((ref): ref is ISqliteRecordRef => !!ref);
      if (entry.campaignIds.length > 1)
        out.finding(
          SqliteLinkFindingCode.BattleClaimedByCampaigns,
          SqliteLinkSeverity.Ambiguous,
          refs,
          `battle ${entry.matchId} is claimed by campaigns ${entry.campaignIds.join(', ')}`,
        );
      if (entry.soloBattle && entry.hostedMatch)
        out.finding(
          SqliteLinkFindingCode.AmbiguousReference,
          SqliteLinkSeverity.Ambiguous,
          refs,
          `battle ${entry.matchId} is both a local solo battle and a hosted match`,
        );
      reportLaunchOverlaps(entry, refs, out);
      return entry as IBattleIdentity;
    })
    .sort((a, b) =>
      a.matchId < b.matchId ? -1 : a.matchId > b.matchId ? 1 : 0,
    );
}
