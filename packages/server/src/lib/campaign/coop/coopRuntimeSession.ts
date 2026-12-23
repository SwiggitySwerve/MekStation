/**
 * Co-op campaign runtime session adapter.
 *
 * Binds the existing CO1/CO2 primitives (`CampaignMatchHost`,
 * `CampaignSyncSession`, `CampaignGmArbiter`) to UI-facing route surfaces:
 * host pending queues, guest proposal transports, and per-mission
 * participation broadcasts.
 *
 * This module is intentionally in-memory. It is the live browser/runtime
 * session layer for an opened co-op campaign, not persisted campaign data.
 *
 * @spec openspec/specs/coop-campaign-sync/spec.md
 */

import type { IPendingProposal } from '@/lib/multiplayer/server/CampaignGmArbiter';
import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  CoopParticipationChoice,
  GmArbitrationMode,
  GmDecision,
  GuestProposalResult,
  IGuestProposal,
} from '@/types/campaign/CoopCampaign';
import type { ICoopSession } from '@/types/campaign/CoopSession';
import type { IForce } from '@/types/campaign/Force';

import { buildCampaignAuthoritativeState } from '@/lib/campaign/coop/campaignAuthoritativeState';
import { registerActiveCoopHost } from '@/lib/campaign/coop/coopHostRegistry';
import {
  hasCoopSessionEnded,
  subscribeCoopSessionEnded,
} from '@/lib/campaign/coop/coopSessionEnded';
import { campaignMarketIntentContext } from '@/lib/campaign/markets/authoritativeOffers';
import { createDefaultCampaignEventStore } from '@/lib/campaign/sync/JournalCampaignEventStore';
import {
  CampaignGmArbiter,
  PRODUCTION_PROPOSAL_TIMEOUT_MS,
} from '@/lib/multiplayer/server/CampaignGmArbiter';
import { CampaignMatchHost } from '@/lib/multiplayer/server/CampaignMatchHost';
import { CampaignSyncSession } from '@/lib/multiplayer/server/CampaignSyncSession';
import { INVALID_CAMPAIGN_INTENT } from '@/types/campaign/CampaignSync';
import { getCoopMatchId } from '@/types/campaign/CoopSession';

// =============================================================================
// Runtime session
// =============================================================================

export interface IOpenCoopRuntimeOptions {
  readonly matchId?: string;
  readonly roomCode?: string;
  readonly hostPlayerId?: string;
  readonly arbitrationMode?: GmArbitrationMode;
  /**
   * The host's live campaign (K14b). Its markets are what a co-op hire or
   * acceptance is judged against, read at each intent. Defaults to the
   * campaign the session opened with.
   */
  readonly readCampaign?: () => ICampaign | null;
}

export interface ICoopRuntimeSession {
  readonly campaignId: string;
  readonly matchId: string;
  readonly host: CampaignMatchHost;
  readonly syncSession: CampaignSyncSession;
  readonly arbiter: CampaignGmArbiter;
}

interface ICoopRuntimeRecord extends ICoopRuntimeSession {
  readonly unregisterHost: () => void;
  readonly resultWaiters: Map<string, (result: GuestProposalResult) => void>;
}

const runtimeByMatchId = new Map<string, ICoopRuntimeRecord>();
const runtimeByCampaignId = new Map<string, ICoopRuntimeRecord>();

export { getCoopMatchId };

export function getCoopLocalPlayerId(
  session: Pick<ICoopSession, 'mode'>,
): 'host' | 'guest' {
  return session.mode === 'host' ? 'host' : 'guest';
}

export function getCoopOtherPlayerId(
  session: Pick<ICoopSession, 'mode'>,
): 'host' | 'guest' {
  return session.mode === 'host' ? 'guest' : 'host';
}

export async function openCoopRuntimeSession(
  campaign: ICampaign,
  options: IOpenCoopRuntimeOptions = {},
): Promise<ICoopRuntimeSession | null> {
  const matchId = options.matchId ?? campaign.coopSession?.matchId;
  if (!matchId || hasCoopSessionEnded(matchId)) return null;

  const existing = runtimeByMatchId.get(matchId);
  if (existing && existing.campaignId === campaign.id) {
    return existing;
  }

  const host = new CampaignMatchHost({
    campaignId: campaign.id,
    hostPlayerId: options.hostPlayerId ?? 'host',
    // The cutover-flag factory, called with no journal factory: it returns
    // the in-memory store whatever CAMPAIGN_JOURNAL_AUTHORITY_ENABLED holds.
    eventStore: createDefaultCampaignEventStore(),
    initialState: buildCampaignAuthoritativeState(campaign),
    intentContext: campaignMarketIntentContext(
      campaign.id,
      options.readCampaign ?? (() => campaign),
    ),
  });
  const syncSession = new CampaignSyncSession(host);
  await syncSession.open(options.roomCode ?? campaign.coopSession?.roomCode);

  const arbiter = new CampaignGmArbiter(
    host,
    options.arbitrationMode ?? 'host-review',
    { proposalTimeoutMs: PRODUCTION_PROPOSAL_TIMEOUT_MS },
  );
  const unregisterHost = registerActiveCoopHost(host);
  // The host ending the session closes this browser's half of it too.
  const stopListening = subscribeCoopSessionEnded(() => {
    if (hasCoopSessionEnded(matchId)) closeCoopRuntimeSession(matchId);
  });
  const record: ICoopRuntimeRecord = {
    campaignId: campaign.id,
    matchId,
    host,
    syncSession,
    arbiter,
    unregisterHost: () => {
      stopListening();
      unregisterHost();
    },
    resultWaiters: new Map(),
  };
  // Timeout auto-vetoes never go through decideGuestProposal, so the
  // waiter must hear them from the arbiter's resolved-result path.
  arbiter.subscribeResolved((result) => {
    resolveGuestProposal(record, result);
  });
  arbiter.subscribeClosed(() => {
    for (const proposalId of Array.from(record.resultWaiters.keys())) {
      resolveGuestProposal(record, sessionClosed(proposalId));
    }
  });

  runtimeByMatchId.set(matchId, record);
  runtimeByCampaignId.set(campaign.id, record);
  return record;
}

export function getCoopRuntimeSessionByMatch(
  matchId: string | undefined,
): ICoopRuntimeSession | null {
  return matchId ? (runtimeByMatchId.get(matchId) ?? null) : null;
}

export function getCoopPendingProposals(
  matchId: string | undefined,
): readonly IPendingProposal[] {
  const runtime = getRuntimeRecord(matchId);
  return runtime?.arbiter.getPendingProposals() ?? [];
}

export function subscribeCoopPendingProposals(
  matchId: string | undefined,
  listener: (pending: readonly IPendingProposal[]) => void,
): () => void {
  const runtime = getRuntimeRecord(matchId);
  if (!runtime) {
    listener([]);
    return () => undefined;
  }
  listener(runtime.arbiter.getPendingProposals());
  return runtime.arbiter.subscribePending(listener);
}

export async function submitGuestProposalToHost(
  matchId: string | undefined,
  proposal: IGuestProposal,
): Promise<GuestProposalResult> {
  const runtime = getRuntimeRecord(matchId);
  if (!runtime) {
    return sessionClosed(proposal.proposalId);
  }

  // The arbiter rejects the duplicate; it must never replace the first waiter.
  if (runtime.resultWaiters.has(proposal.proposalId)) {
    return runtime.arbiter.submitProposal(proposal);
  }
  return new Promise<GuestProposalResult>((resolve, reject) => {
    // Admission can synchronously notify a host that closes or decides. Install
    // the waiter first so that terminal result cannot fall through the gap.
    runtime.resultWaiters.set(proposal.proposalId, resolve);
    void runtime.arbiter.submitProposal(proposal).then(
      (initial) => {
        if (initial.status !== 'pending') {
          if (runtime.resultWaiters.get(proposal.proposalId) === resolve) {
            runtime.resultWaiters.delete(proposal.proposalId);
          }
          resolve(initial);
        }
      },
      (error: unknown) => {
        if (runtime.resultWaiters.get(proposal.proposalId) === resolve) {
          runtime.resultWaiters.delete(proposal.proposalId);
        }
        reject(error);
      },
    );
  });
}

export async function decideGuestProposal(
  matchId: string | undefined,
  proposalId: string,
  decision: GmDecision,
): Promise<GuestProposalResult | null> {
  const runtime = getRuntimeRecord(matchId);
  if (!runtime) return null;

  const result = await runtime.arbiter.decide(proposalId, decision);
  if (result) {
    resolveGuestProposal(runtime, result);
  }
  return result;
}

export function closeCoopRuntimeSession(matchId: string): void {
  const runtime = runtimeByMatchId.get(matchId);
  if (!runtime) return;
  runtime.arbiter.close();
  runtime.host.close();
  runtime.unregisterHost();
  runtimeByMatchId.delete(matchId);
  runtimeByCampaignId.delete(runtime.campaignId);
}

export function _resetCoopRuntimeSessions(): void {
  for (const runtime of Array.from(runtimeByMatchId.values())) {
    runtime.arbiter.close();
    runtime.host.close();
    runtime.unregisterHost();
  }
  runtimeByMatchId.clear();
  runtimeByCampaignId.clear();
  participationByMission.clear();
}

function getRuntimeRecord(
  matchId: string | undefined,
): ICoopRuntimeRecord | null {
  return matchId ? (runtimeByMatchId.get(matchId) ?? null) : null;
}

function resolveGuestProposal(
  runtime: ICoopRuntimeRecord,
  result: GuestProposalResult,
): void {
  const waiter = runtime.resultWaiters.get(result.proposalId);
  if (!waiter) return;
  runtime.resultWaiters.delete(result.proposalId);
  waiter(result);
}

function sessionClosed(proposalId: string): GuestProposalResult {
  return {
    status: 'mechanically-rejected',
    proposalId,
    code: INVALID_CAMPAIGN_INTENT,
    reason: 'session-closed',
  };
}

// =============================================================================
// Participation broadcast
// =============================================================================

export interface ICoopParticipationRecord {
  readonly matchId: string;
  readonly missionId: string;
  readonly playerId: 'host' | 'guest' | string;
  readonly role: 'host' | 'guest';
  readonly choice: CoopParticipationChoice;
  readonly force: IForce;
}

type ParticipationListener = (
  records: readonly ICoopParticipationRecord[],
) => void;

interface IParticipationBucket {
  readonly records: Map<string, ICoopParticipationRecord>;
  readonly listeners: Set<ParticipationListener>;
}

const participationByMission = new Map<string, IParticipationBucket>();

export function publishCoopParticipation(
  record: ICoopParticipationRecord,
): void {
  const bucket = getParticipationBucket(record.matchId, record.missionId);
  bucket.records.set(record.playerId, record);
  notifyParticipation(bucket);
}

export function getCoopParticipationRecords(
  matchId: string | undefined,
  missionId: string | undefined,
): readonly ICoopParticipationRecord[] {
  if (!matchId || !missionId) return [];
  const bucket = participationByMission.get(
    participationKey(matchId, missionId),
  );
  return bucket ? Array.from(bucket.records.values()) : [];
}

export function subscribeCoopParticipation(
  matchId: string | undefined,
  missionId: string | undefined,
  listener: ParticipationListener,
): () => void {
  if (!matchId || !missionId) {
    listener([]);
    return () => undefined;
  }
  const bucket = getParticipationBucket(matchId, missionId);
  bucket.listeners.add(listener);
  listener(Array.from(bucket.records.values()));
  return () => {
    bucket.listeners.delete(listener);
  };
}

function getParticipationBucket(
  matchId: string,
  missionId: string,
): IParticipationBucket {
  const key = participationKey(matchId, missionId);
  let bucket = participationByMission.get(key);
  if (!bucket) {
    bucket = { records: new Map(), listeners: new Set() };
    participationByMission.set(key, bucket);
  }
  return bucket;
}

function notifyParticipation(bucket: IParticipationBucket): void {
  const records = Array.from(bucket.records.values());
  bucket.listeners.forEach((listener) => listener(records));
}

function participationKey(matchId: string, missionId: string): string {
  return `${matchId}:${missionId}`;
}
