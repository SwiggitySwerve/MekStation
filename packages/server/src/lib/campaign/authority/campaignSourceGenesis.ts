/**
 * Campaign source-instance genesis (design-campaign-authority-and-sync
 * task 1.1, journal half; design D1/D2/D10).
 *
 * When journal authority is enabled, campaign creation appends one genesis
 * event — a `CampaignSnapshotPublished` of the created campaign's
 * authoritative projection at sequence 0 under a `system` principal — and
 * persists a journal-native cutover marker, BEFORE the creation is
 * acknowledged to the client. The projection is derived server-side from
 * the stored `SerializedCampaign` envelope by mirroring the co-op wire
 * builder's exact rules (`buildCampaignAuthoritativeState`), so the source and the wire agree on what a campaign's
 * authoritative state is.
 *
 * `campaignSnapshotCommand` builds that snapshot for the genesis and for a
 * record checkpoint; the PUT route appends either in the same transaction
 * as the row write (`campaignRecordJournalSave`), taking the genesis on a
 * create only while `isCampaignJournalAuthorityEnabled()` is true.
 */

import type { ICampaignCutoverMarker } from '@/lib/campaign/authority/campaignCutoverMarker';
import type {
  IEventJournal,
  IResolvedJournalPrincipal,
} from '@/lib/events/journal/EventJournalContract';
import type {
  ICampaignAuthoritativeState,
  ICampaignEvent,
} from '@/types/campaign/CampaignSync';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { campaignDaysBetween } from '@/lib/campaign/campaignCalendar';
import {
  projectForceCommand,
  projectForceUnits,
  projectRosterUnits,
} from '@/lib/campaign/coop/campaignAuthoritativeState';
import { freezeCampaignEvent } from '@/lib/campaign/sync/campaignEventScope';
import { computeCampaignStateDigest } from '@/lib/campaign/sync/campaignStateDigest';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';

import {
  appendCampaignCommandBatch,
  type ICampaignJournalEnvelope,
} from '../sync/JournalCampaignEventStore';
import { createJournalNativeMarker } from './campaignAuthorityMigration';

/**
 * The authoritative state of a stored envelope. Roster and forces go through
 * the wire builder's own projections (`buildCampaignAuthoritativeState`);
 * day, balance and standings are read from the stored shapes here, and the
 * parity test holds them to the wire builder's answer. Pilots and contracts
 * stay empty, as that builder leaves them.
 */
export function authoritativeStateFromSerializedCampaign(
  envelope: SerializedCampaign,
): ICampaignAuthoritativeState {
  const body = envelope.body;
  const base = createEmptyCampaignState(envelope.campaignId);
  const forces = new Map(body.forces);
  const rosterUnits = projectRosterUnits(
    forces,
    body.rosterProjection?.units ?? [],
  );
  const forceCommand = projectForceCommand(forces);
  return {
    ...base,
    day: dayBetween(body.campaignStartDate, body.currentDate),
    balance: Number.isFinite(body.finances.balance) ? body.finances.balance : 0,
    rosterUnits,
    forceUnits: projectForceUnits(forces, new Set(Object.keys(rosterUnits))),
    ...(Object.keys(forceCommand).length > 0 && { forceCommand }),
    factionStanding: Object.fromEntries(
      Object.entries(body.factionStandings).map(([factionId, standing]) => [
        factionId,
        standing.regard,
      ]),
    ),
  };
}

/**
 * The projection's campaign day: calendar days from `start` to `current`
 * (0 without a start or with an unparseable date). Exported so the record
 * rewrite after a command can tell whether the stored date already maps
 * to the journal's day.
 */
export function dayBetween(start: string | undefined, current: string): number {
  const currentTime = new Date(current).getTime();
  const startTime =
    start === undefined ? currentTime : new Date(start).getTime();
  if (!Number.isFinite(currentTime) || !Number.isFinite(startTime)) {
    return 0;
  }
  return campaignDaysBetween(new Date(startTime), new Date(currentTime));
}

export type CampaignGenesisResult =
  | {
      readonly kind: 'genesis-appended';
      readonly marker: ICampaignCutoverMarker;
      readonly stateDigest: string;
    }
  | { readonly kind: 'already-journaled' }
  | { readonly kind: 'invalid-campaign-projection'; readonly reason: string };

export function campaignSnapshotEvent(
  state: ICampaignAuthoritativeState,
  sequence: number,
  ts: string,
  authorPlayerId: string,
): ICampaignEvent<'CampaignSnapshotPublished'> {
  return freezeCampaignEvent({
    sequence,
    campaignId: state.campaignId,
    ts,
    authorPlayerId,
    type: 'CampaignSnapshotPublished',
    scope: 'campaign',
    payload: { state, revision: sequence },
  });
}

export type CampaignSnapshotCommand =
  | {
      readonly kind: 'ready';
      readonly campaignId: string;
      readonly commandId: string;
      readonly events: readonly ICampaignEvent[];
      readonly expectedPostStateDigest: string;
      readonly principal: IResolvedJournalPrincipal;
    }
  | { readonly kind: 'invalid-campaign-projection'; readonly reason: string };

/**
 * The `CampaignSnapshotPublished` command of `envelope`'s projection at
 * `sequence` (payload revision = sequence, `system` author, scope
 * `campaign`), or the projection's refusal; it appends nothing. When
 * `journalState` is given, its pilots, contracts and salvagePool replace
 * the projection's (the envelope does not represent them, so a snapshot of
 * the record keeps what the journal holds). Genesis: command
 * `campaign-genesis:<id>`, actor `campaign-source-genesis`; checkpoint:
 * `campaign-checkpoint:<id>:<sequence>`, actor `campaign-record-checkpoint`.
 */
export function campaignSnapshotCommand(input: {
  readonly envelope: SerializedCampaign;
  readonly purpose: 'genesis' | 'checkpoint';
  readonly sequence: number;
  readonly occurredAt: string;
  readonly journalState?: Pick<
    ICampaignAuthoritativeState,
    'pilots' | 'contracts' | 'salvagePool' | 'houseRules' | 'forceCommand'
  >;
}): CampaignSnapshotCommand {
  let state: ICampaignAuthoritativeState;
  try {
    const projected = authoritativeStateFromSerializedCampaign(input.envelope);
    state =
      input.journalState === undefined
        ? projected
        : {
            ...projected,
            // A journal that has told of command keeps telling, so clearing
            // the last commander or company lance reaches a guest.
            ...(input.journalState.forceCommand && {
              forceCommand: projected.forceCommand ?? {},
            }),
            ...(input.journalState.houseRules && {
              houseRules: input.journalState.houseRules,
            }),
            pilots: input.journalState.pilots,
            contracts: input.journalState.contracts,
            salvagePool: input.journalState.salvagePool,
          };
  } catch (error) {
    return {
      kind: 'invalid-campaign-projection',
      reason: error instanceof Error ? error.message : 'projection failed',
    };
  }
  const campaignId = input.envelope.campaignId;
  const genesis = input.purpose === 'genesis';
  const snapshotEvent = campaignSnapshotEvent(
    state,
    input.sequence,
    input.occurredAt,
    'system',
  );
  return {
    kind: 'ready',
    campaignId,
    commandId: genesis
      ? `campaign-genesis:${campaignId}`
      : `campaign-checkpoint:${campaignId}:${input.sequence}`,
    events: [snapshotEvent],
    expectedPostStateDigest: computeCampaignStateDigest(state),
    principal: {
      actorKind: 'system',
      actorId: genesis
        ? 'campaign-source-genesis'
        : 'campaign-record-checkpoint',
      authorityType: 'campaign-source',
      authorityId: campaignId,
    },
  };
}

/**
 * Append the genesis snapshot and persist the journal-native marker.
 * Idempotency rides the journal's command identity: an IDENTICAL retried
 * genesis replays the cached committed batch (success again, nothing
 * double-appended, the marker upsert repeats harmlessly), while a
 * DIVERGENT retry or an already-populated stream reports
 * `already-journaled` without appending or overwriting.
 */
export async function appendCampaignGenesis(
  journal: IEventJournal<ICampaignJournalEnvelope>,
  writeMarker: (marker: ICampaignCutoverMarker) => void,
  input: {
    readonly envelope: SerializedCampaign;
    readonly occurredAt: string;
  },
): Promise<CampaignGenesisResult> {
  const command = campaignSnapshotCommand({
    ...input,
    purpose: 'genesis',
    sequence: 0,
  });
  if (command.kind !== 'ready') return command;
  const campaignId = command.campaignId;
  const stateDigest = command.expectedPostStateDigest;

  const result = await appendCampaignCommandBatch(journal, command);
  if (
    result.kind === 'sequence-conflict' ||
    result.kind === 'command-identity-conflict'
  ) {
    return { kind: 'already-journaled' };
  }
  if (result.kind !== 'committed') {
    return {
      kind: 'invalid-campaign-projection',
      reason: 'journal append rejected the genesis batch',
    };
  }
  const marker = createJournalNativeMarker(campaignId);
  writeMarker(marker);
  return { kind: 'genesis-appended', marker, stateDigest };
}
