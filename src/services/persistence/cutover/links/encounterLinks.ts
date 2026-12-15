/**
 * Launch records that tie a repository encounter to its battle: the
 * ordinary launch's opening receipt and the hosted co-op link. Each is
 * checked against its own stored digest, the encounter it names and, for
 * a hosted link, the durable match whose request fingerprint it binds.
 *
 * A pre-battle restart or a demotion in an older database can leave an
 * opening superseded. Current force deletion preserves stored matches.
 * Completed encounters and hosted matches may be deleted or pruned.
 * These cases are informational. A hosted link whose encounter no longer names its
 * match, or a completed encounter whose match is still running, is one
 * its owner would refuse, so it is a conflict.
 *
 * @spec openspec/specs/encounter-system/spec.md
 * @spec openspec/changes/complete-encounters-without-page/tasks.md (section 4)
 */
import type { MatchStatus } from '@/types/multiplayer/MatchStatus';

import {
  checkStoredOpening,
  ENCOUNTER_OPENINGS_TABLE,
  OpeningRefusal,
} from '@/services/encounter/EncounterOpeningReceipt';
import {
  HOSTED_ENCOUNTER_LINKS_TABLE,
  hostedEncounterLinkDigest,
} from '@/services/encounter/HostedEncounterLink';
import { EncounterStatus } from '@/types/encounter';

import type { ICampaignIndex } from './campaignLinks';
import type { IHostedMatch } from './hostedMatchLinks';

import { indexBy, type SqliteLinkCollector } from './sqliteLinkCollector';
import {
  type ISqliteLinkRow,
  type SqliteLinkReader,
  text,
} from './sqliteLinkReader';
import {
  EncounterLinkState,
  type IBattleIdentity,
  type IEncounterOpeningRecord,
  type IHostedEncounterLinkRecord,
  type ISqliteRecordRef,
  SqliteLinkFindingCode,
  SqliteLinkKind,
  SqliteLinkSeverity,
} from './sqliteLinkTypes';

export { ENCOUNTER_OPENINGS_TABLE };

const TERMINAL_MATCH: MatchStatus = 'completed';
const LAUNCHED: ReadonlySet<string | null> = new Set([
  EncounterStatus.Launched,
  EncounterStatus.Completed,
]);

export interface IEncounterLaunchRecords {
  readonly openings: ReadonlyMap<string, IEncounterOpeningRecord>;
  readonly hostedLinks: ReadonlyMap<string, IHostedEncounterLinkRecord>;
}

/** What the battle scan has already read. */
export interface IEncounterLaunchInputs {
  readonly campaign: SqliteLinkReader | null;
  readonly matches: SqliteLinkReader | null;
  readonly campaigns: ICampaignIndex;
  /** `encounters` rows by id. */
  readonly encounters: ReadonlyMap<string, readonly ISqliteLinkRow[]>;
  /** Parseable hosted matches by match id. */
  readonly metas: ReadonlyMap<string, IHostedMatch>;
}

export function scanEncounterLaunches(
  { campaign, matches, campaigns, encounters, metas }: IEncounterLaunchInputs,
  out: SqliteLinkCollector,
): IEncounterLaunchRecords {
  const openings = new Map<string, IEncounterOpeningRecord>();
  const hostedLinks = new Map<string, IHostedEncounterLinkRecord>();
  if (!campaign) return { openings, hostedLinks };
  const conflict = (
    code: SqliteLinkFindingCode,
    refs: ISqliteRecordRef[],
    detail: string,
  ) => out.finding(code, SqliteLinkSeverity.Conflict, refs, detail);
  const bySession = indexBy([...encounters.values()].flat(), (row) =>
    text(row.cells.game_session_id),
  );
  /** Every other encounter that names this match makes the launch ambiguous. */
  const claimedElsewhere = (
    from: ISqliteRecordRef,
    label: string,
    matchId: string,
    encounterId: string,
  ) => {
    const others = (bySession.get(matchId) ?? []).filter(
      (row) => text(row.cells.id) !== encounterId,
    );
    if (others.length > 0)
      out.finding(
        SqliteLinkFindingCode.AmbiguousReference,
        SqliteLinkSeverity.Ambiguous,
        [from, ...others.map((row) => row.ref)],
        `${label}: another encounter also names the match`,
      );
  };

  for (const row of campaign.table(ENCOUNTER_OPENINGS_TABLE).rows) {
    const matchId = text(row.cells.match_id) ?? '';
    const encounterId = text(row.cells.encounter_id) ?? '';
    const campaignId = text(row.cells.campaign_id) ?? '';
    const label = `opening ${matchId}`;
    const digest = text(row.cells.digest) ?? '';
    // The receipt owner judges the row exactly as the launch owner does.
    const check = checkStoredOpening({
      match_id: matchId,
      encounter_id: encounterId,
      campaign_id: campaignId,
      opening: text(row.cells.opening) ?? '',
      digest,
    });
    const refused = new Set(check.refusals);
    if (refused.has(OpeningRefusal.Unparseable)) {
      out.finding(
        SqliteLinkFindingCode.UnparseableRecord,
        SqliteLinkSeverity.Unsupported,
        [row.ref],
        `${label}: the opening is not JSON`,
      );
    } else {
      if (!check.digestMatches)
        conflict(
          SqliteLinkFindingCode.LinkDigestMismatch,
          [row.ref],
          `${label}: the stored digest is not the hash of the stored opening`,
        );
      if (refused.has(OpeningRefusal.Identity))
        conflict(
          SqliteLinkFindingCode.IdentityMismatch,
          [row.ref],
          `${label}: the opening event names another match, encounter or campaign`,
        );
      if (refused.has(OpeningRefusal.Rules))
        conflict(
          SqliteLinkFindingCode.RuleRecordInconsistent,
          [row.ref],
          `${label}: the battle opening owner refuses its recorded rules`,
        );
      if (refused.has(OpeningRefusal.Binding))
        conflict(
          SqliteLinkFindingCode.IdentityMismatch,
          [row.ref],
          `${label}: the opening is not an ordinary launch of its campaign`,
        );
    }
    const targets = encounters.get(encounterId) ?? [];
    out.link({
      kind: SqliteLinkKind.OpeningToEncounter,
      from: row.ref,
      field: 'encounter_id',
      targetId: encounterId,
      targets: targets.map((target) => target.ref),
      required: false,
    });
    let encounterState = EncounterLinkState.EncounterAbsent;
    let encounterCompleted: boolean | null = null;
    if (targets.length === 1) {
      const [encounter] = targets;
      if (text(encounter.cells.game_session_id) !== matchId) {
        encounterState = EncounterLinkState.Superseded;
      } else {
        encounterState = EncounterLinkState.Current;
        encounterCompleted =
          text(encounter.cells.status) === EncounterStatus.Completed;
        if (!LAUNCHED.has(text(encounter.cells.status)))
          conflict(
            SqliteLinkFindingCode.IdentityMismatch,
            [row.ref, encounter.ref],
            `${label}: encounter ${encounterId} names the match but was never launched`,
          );
      }
    }
    claimedElsewhere(row.ref, label, matchId, encounterId);
    openings.set(matchId, {
      ref: row.ref,
      encounterId,
      campaignId,
      digestVerified: check.digestMatches,
      openingDigest: check.accepted ? digest : null,
      encounterState,
      encounterCompleted,
    });
  }

  const matchRows = indexBy(matches?.table('mp_matches').rows ?? [], (row) =>
    text(row.cells.match_id),
  );
  const sessionKey = (campaignId: unknown, sessionId: unknown) =>
    JSON.stringify([campaignId, sessionId]);
  const sessions = indexBy(campaign.table('campaign_session').rows, (row) =>
    sessionKey(row.cells.campaign_id, row.cells.session_id),
  );
  for (const row of campaign.table(HOSTED_ENCOUNTER_LINKS_TABLE).rows) {
    const matchId = text(row.cells.match_id) ?? '';
    const encounterId = text(row.cells.encounter_id) ?? '';
    const campaignId = text(row.cells.campaign_id) ?? '';
    const sessionId = text(row.cells.session_id) ?? '';
    const missionId = text(row.cells.mission_id) ?? '';
    const contractId = text(row.cells.contract_id);
    const scenarioId = text(row.cells.scenario_id);
    const label = `hosted link ${matchId}`;
    const targets = encounters.get(encounterId) ?? [];
    const match = matchRows.get(matchId) ?? [];
    const owner = campaigns.parsed.get(campaignId);
    out.link({
      kind: SqliteLinkKind.HostedLinkToEncounter,
      from: row.ref,
      field: 'encounter_id',
      targetId: encounterId,
      targets: targets.map((target) => target.ref),
      required: false,
    });
    // Completed matches are pruned after their retention window.
    out.link({
      kind: SqliteLinkKind.HostedLinkToMatch,
      from: row.ref,
      field: 'match_id',
      targetId: matchId,
      targets: match.map((target) => target.ref),
      required: false,
      checked: matches !== null,
    });
    out.link({
      kind: SqliteLinkKind.HostedLinkToCampaignSession,
      from: row.ref,
      field: 'campaign_id+session_id',
      targetId: sessionId,
      targets: (sessions.get(sessionKey(campaignId, sessionId)) ?? []).map(
        (target) => target.ref,
      ),
      required: true,
    });
    out.link({
      kind: SqliteLinkKind.HostedLinkToMission,
      from: row.ref,
      field: 'mission_id',
      targetId: missionId,
      targets: owner?.identity.missionIds.includes(missionId)
        ? [owner.row.ref]
        : [],
      required: true,
    });

    let digestVerified: boolean | null = null;
    const meta = metas.get(matchId)?.meta;
    if (meta) {
      const mission = meta.coopMission;
      const refs = [row.ref, ...match.map((target) => target.ref)];
      if (!mission) {
        conflict(
          SqliteLinkFindingCode.IdentityMismatch,
          refs,
          `${label}: the match is not an accepted co-op mission`,
        );
      } else {
        const configured = meta.config?.encounterId;
        if (
          mission.campaignId !== campaignId ||
          mission.sessionId !== sessionId ||
          mission.missionId !== missionId ||
          (meta.config?.contractId ?? null) !== contractId ||
          (meta.config?.scenarioId ?? null) !== scenarioId ||
          (!!configured && configured !== encounterId)
        )
          conflict(
            SqliteLinkFindingCode.IdentityMismatch,
            refs,
            `${label}: the link names another campaign, session, mission, contract, scenario or encounter than its match`,
          );
        digestVerified =
          hostedEncounterLinkDigest({
            encounterId,
            matchId,
            campaignId,
            sessionId,
            missionId,
            contractId,
            scenarioId,
            requestFingerprint: mission.requestFingerprint,
          }) === text(row.cells.digest);
        if (!digestVerified)
          conflict(
            SqliteLinkFindingCode.LinkDigestMismatch,
            refs,
            `${label}: the stored digest does not bind the link to the match request`,
          );
      }
    }

    let encounterState = EncounterLinkState.EncounterAbsent;
    let encounterCompleted: boolean | null = null;
    if (targets.length === 1) {
      const [encounter] = targets;
      const status = text(encounter.cells.status);
      if (
        text(encounter.cells.game_session_id) !== matchId ||
        !LAUNCHED.has(status)
      ) {
        encounterState = EncounterLinkState.Superseded;
        conflict(
          SqliteLinkFindingCode.IdentityMismatch,
          [row.ref, encounter.ref],
          `${label}: encounter ${encounterId} no longer names the match`,
        );
      } else {
        encounterState = EncounterLinkState.Current;
        encounterCompleted = status === EncounterStatus.Completed;
        const matchStatus =
          match.length === 1 ? text(match[0].cells.status) : null;
        if (
          encounterCompleted &&
          matchStatus !== null &&
          matchStatus !== TERMINAL_MATCH
        )
          conflict(
            SqliteLinkFindingCode.TerminalStateConflict,
            [row.ref, encounter.ref, match[0].ref],
            `${label}: encounter ${encounterId} is complete while the match is ${matchStatus}`,
          );
      }
    }
    claimedElsewhere(row.ref, label, matchId, encounterId);
    hostedLinks.set(matchId, {
      ref: row.ref,
      encounterId,
      campaignId,
      sessionId,
      missionId,
      digestVerified,
      encounterState,
      encounterCompleted,
    });
  }
  return { openings, hostedLinks };
}

type IBattleLaunchFields = Pick<
  IBattleIdentity,
  'encounterOpening' | 'hostedEncounterLink'
> & { encounterIds: string[] };

/** Put each launch record on its battle and mention its encounter once. */
export function attachEncounterLaunches(
  launches: IEncounterLaunchRecords,
  battle: (matchId: string) => {
    -readonly [K in keyof IBattleLaunchFields]: IBattleLaunchFields[K];
  },
): void {
  const mention = (entry: { encounterIds: string[] }, encounterId: string) => {
    if (!entry.encounterIds.includes(encounterId))
      entry.encounterIds.push(encounterId);
  };
  for (const [matchId, opening] of launches.openings) {
    const entry = battle(matchId);
    entry.encounterOpening = opening;
    mention(entry, opening.encounterId);
  }
  for (const [matchId, link] of launches.hostedLinks) {
    const entry = battle(matchId);
    entry.hostedEncounterLink = link;
    mention(entry, link.encounterId);
  }
}

/** An ordinary opening belongs to no other kind of battle record. */
export function reportLaunchOverlaps(
  entry: IBattleIdentity,
  refs: readonly ISqliteRecordRef[],
  out: SqliteLinkCollector,
): void {
  const ambiguous = (detail: string) =>
    out.finding(
      SqliteLinkFindingCode.AmbiguousReference,
      SqliteLinkSeverity.Ambiguous,
      refs,
      `battle ${entry.matchId} ${detail}`,
    );
  if (
    entry.encounterOpening &&
    (entry.soloBattle || entry.hostedMatch || entry.hostedEncounterLink)
  )
    ambiguous('has an ordinary opening and another battle record');
  if (entry.hostedEncounterLink && entry.soloBattle)
    ambiguous('has a hosted encounter link and a local solo battle');
}
