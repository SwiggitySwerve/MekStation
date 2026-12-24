/**
 * Locked door bodies for `CampaignMatchHost` (finding #78).
 *
 * WHY THEY LIVE HERE. The host file is the public door surface and the
 * single-writer lock. Adding the reconcile batch door pushed it past
 * the line budget. These bodies are one concern: the work each door
 * does AFTER the lock is already held. Lifting them keeps the host as
 * the acquisition facade and leaves the bodies callable from both the
 * public doors and `runBatchExclusive` without a re-entrant lock.
 */

import type { MissionForceRefusal } from '@/lib/campaign/coop/missionForces';
import type { ICampaignEventStore } from '@/lib/campaign/sync/ICampaignEventStore';
import type {
  CampaignRosterChangeKind,
  ICampaignRosterUnitChange,
} from '@/lib/multiplayer/server/campaignHostDoors';
import type { ICampaignIntentCommandIdentity } from '@/lib/multiplayer/server/campaignIntentIdentity';
import type {
  ICampaignIntentContext,
  UnsequencedCampaignEvent,
} from '@/lib/multiplayer/server/CampaignMatchHostIntent';
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type {
  CampaignHostCommand,
  CampaignIntentResult,
  ICampaignAuthoritativeState,
  ICampaignEvent,
  IMissionForceChosenPayload,
} from '@/types/campaign/CampaignSync';

import {
  decideMissionForce,
  missionForcesOf,
} from '@/lib/campaign/coop/missionForces';
import {
  CampaignIntentIdentityConflictError,
  campaignIntentIdentityDeps,
  intentCommandIdentity,
  replayCommittedIntent,
} from '@/lib/multiplayer/server/campaignIntentIdentity';
import { validateCampaignIntent } from '@/lib/multiplayer/server/CampaignMatchHostIntent';
import { loadStarMap } from '@/lib/starmap/starMap';
import { INVALID_CAMPAIGN_INTENT } from '@/types/campaign/CampaignSync';
import { parseCampaignIntent } from '@/types/campaign/campaignSyncSchemas';
import { nowIso } from '@/types/multiplayer/Protocol';

import type {
  CampaignCommitOutcome,
  ICampaignCommitControls,
} from './campaignHostBatchCommit';

import { resultOfCommit, throwCommitFailure } from './campaignHostBatchCommit';

/**
 * The host facts a locked door reads and moves. Named so a later edit
 * cannot quietly reach for a sixth field the lock does not cover.
 */
export interface ICampaignMatchHostLockedContext {
  readonly campaignId: string;
  readonly hostPlayerId: string;
  readonly eventStore: ICampaignEventStore;
  /** The authority's market reader; absent refuses every `HireOffer`. */
  readonly intentContext?: ICampaignIntentContext;
  readonly isOpened: () => boolean;
  readonly isClosed: () => boolean;
  readonly markOpened: () => void;
  readonly recoverExistingState: () => Promise<void>;
  readonly readState: () => ICampaignAuthoritativeState;
  readonly nextSequence: () => Promise<number>;
  readonly commitEvents: (
    events: readonly UnsequencedCampaignEvent[],
    identity?: ICampaignIntentCommandIdentity,
    controls?: ICampaignCommitControls,
  ) => Promise<CampaignCommitOutcome>;
}

/** P2CG1B: a door's answer before any commit, or the commit's outcome. */
export type CampaignDoorOutcome =
  | { readonly kind: 'answered'; readonly result: CampaignIntentResult }
  | CampaignCommitOutcome;

/** A door outcome as an uncontrolled door's wire result. */
export function resultOfDoor(
  outcome: CampaignDoorOutcome,
): CampaignIntentResult {
  return outcome.kind === 'answered' ? outcome.result : resultOfCommit(outcome);
}

function answered(result: CampaignIntentResult): CampaignDoorOutcome {
  return { kind: 'answered', result };
}

function sessionClosed(): CampaignIntentResult {
  return {
    ok: false,
    code: INVALID_CAMPAIGN_INTENT,
    reason: 'session-closed',
  };
}

async function commitValidated(
  host: ICampaignMatchHostLockedContext,
  events: readonly UnsequencedCampaignEvent[],
  identity?: ICampaignIntentCommandIdentity,
  controls?: ICampaignCommitControls,
): Promise<CampaignDoorOutcome> {
  try {
    return await host.commitEvents(events, identity, controls);
  } catch (error) {
    if (error instanceof CampaignIntentIdentityConflictError) {
      return answered(
        campaignIntentIdentityDeps(host.campaignId, host.eventStore).conflict(),
      );
    }
    throw error;
  }
}

/** Baseline snapshot as sequence 0; idempotent once opened or closed. */
export async function openLocked(
  host: ICampaignMatchHostLockedContext,
): Promise<void> {
  if (host.isOpened() || host.isClosed()) return;
  // A registration snapshot is only a seed for an empty log. Existing
  // campaigns may have changed since registration, including their rules.
  if ((await host.nextSequence()) > 0) {
    await host.recoverExistingState();
    host.markOpened();
    return;
  }
  host.markOpened();
  const outcome = await host.commitEvents([
    {
      type: 'CampaignSnapshotPublished',
      campaignId: host.campaignId,
      authorPlayerId: host.hostPlayerId,
      ts: nowIso(),
      // Shared ledger baseline for every co-op participant, not GM-only.
      scope: 'campaign',
      payload: { state: host.readState() },
    },
  ]);
  // A failure rethrows and a lost race is ignored, as before.
  if (outcome.kind !== 'committed' && outcome.kind !== 'lost-race') {
    throwCommitFailure(outcome);
  }
}

/** A journey is judged against the star map, which is a download of its own. */
async function loadStarMapForJourney(
  intent: CampaignHostCommand,
): Promise<void> {
  if (intent.kind === 'AdvanceDay' && intent.payload.travelToSystemId) {
    await loadStarMap();
  }
}

/** Guest path: closed-check, zod parse, validate, commit, broadcast. */
export async function handleIntentLocked(
  host: ICampaignMatchHostLockedContext,
  rawIntent: unknown,
): Promise<CampaignIntentResult> {
  if (host.isClosed()) return sessionClosed();

  const intent = parseCampaignIntent(rawIntent);
  if (intent === null) {
    return {
      ok: false,
      code: INVALID_CAMPAIGN_INTENT,
      reason: 'malformed-intent',
    };
  }

  const retry = await replayCommittedIntent(
    campaignIntentIdentityDeps(host.campaignId, host.eventStore),
    intent,
  );
  if (retry) return retry;
  await loadStarMapForJourney(intent);

  // Guest-facing path: derived events are attributed to the guest
  // author. CO1 has one host/guest pair and no player id on the intent,
  // so a stable guest:<campaignId> author stands in until CO2 threads
  // the real guest player id through the GM surface.
  const validation = validateCampaignIntent(
    intent,
    host.readState(),
    `guest:${intent.campaignId}`,
    nowIso(),
    host.hostPlayerId,
    host.intentContext,
  );
  if (!validation.ok) return validation;

  return resultOfDoor(
    await commitValidated(
      host,
      validation.events,
      intentCommandIdentity(host.campaignId, intent),
    ),
  );
}

/**
 * Host path: closed-check, retry replay by intent id, validation against the
 * ledger, then commit under the intent's identity. Takes a campaign intent or
 * the host-only ApplyGmIntervention.
 */
export async function applyHostIntentLocked(
  host: ICampaignMatchHostLockedContext,
  intent: CampaignHostCommand,
  controls?: ICampaignCommitControls,
): Promise<CampaignDoorOutcome> {
  if (host.isClosed()) return answered(sessionClosed());
  const retry = await replayCommittedIntent(
    campaignIntentIdentityDeps(host.campaignId, host.eventStore),
    intent,
  );
  if (retry) return answered(retry);
  await loadStarMapForJourney(intent);
  const validation = validateCampaignIntent(
    intent,
    host.readState(),
    host.hostPlayerId,
    nowIso(),
    host.hostPlayerId,
    host.intentContext,
  );
  if (!validation.ok) return answered(validation);
  return commitValidated(
    host,
    validation.events,
    intentCommandIdentity(host.campaignId, intent),
    controls,
  );
}

/** Grow the salvage pool; a non-positive credit is a no-op rejection. */
export async function creditSalvagePoolLocked(
  host: ICampaignMatchHostLockedContext,
  value: number,
  reason: string,
): Promise<CampaignIntentResult> {
  if (host.isClosed()) return sessionClosed();
  if (!(value > 0) || !Number.isFinite(value)) {
    return {
      ok: false,
      code: INVALID_CAMPAIGN_INTENT,
      reason: 'malformed-intent',
    };
  }
  void reason;
  const outcome = await host.commitEvents([
    {
      type: 'SalvageAllocated',
      campaignId: host.campaignId,
      authorPlayerId: host.hostPlayerId,
      ts: nowIso(),
      // Post-battle salvage is a shared ledger fact.
      scope: 'campaign',
      payload: {
        value,
        poolRemaining: host.readState().salvagePool + value,
      },
    },
  ]);
  return resultOfCommit(outcome);
}

/** Host-authoritative roster mutation from a resolved battle. */
export async function applyRosterUnitChangeLocked(
  host: ICampaignMatchHostLockedContext,
  campaignId: string,
  change: CampaignRosterChangeKind,
  unit: ICampaignRosterUnitChange,
  intentTag: string,
): Promise<CampaignIntentResult> {
  if (host.isClosed()) return sessionClosed();
  if (campaignId !== host.campaignId) {
    return {
      ok: false,
      code: INVALID_CAMPAIGN_INTENT,
      reason: 'campaign-mismatch',
    };
  }
  void intentTag;
  const outcome = await host.commitEvents([
    {
      type: 'RosterUnitChanged',
      campaignId: host.campaignId,
      authorPlayerId: host.hostPlayerId,
      ts: nowIso(),
      // Roster mutations are shared ledger facts.
      scope: 'campaign',
      payload: { change, unit },
    },
  ]);
  return resultOfCommit(outcome);
}

/** What came of a player's (or the game master's) force pick. */
export type MissionForceResult =
  | { readonly ok: true; readonly unchanged: boolean }
  | {
      readonly ok: false;
      readonly reason: MissionForceRefusal | 'session-closed' | 'lost-race';
    };

/**
 * Record one force pick. The rule and the picks so far are read from the
 * record under the lock, so two players asking for one force are answered in
 * order, and asking again for what stands records nothing.
 */
export async function chooseMissionForceLocked(
  host: ICampaignMatchHostLockedContext,
  readEvents: () => Promise<readonly ICampaignEvent[]>,
  input: {
    readonly actorId: string;
    readonly pick: IMissionForceChosenPayload;
    readonly asDefault?: boolean;
    readonly isParticipant: (playerId: string) => boolean;
    readonly unitStaysHome?: (unitId: string) => boolean;
  },
): Promise<MissionForceResult> {
  if (host.isClosed()) return { ok: false, reason: 'session-closed' };
  const decided = decideMissionForce({
    ...input,
    picks: missionForcesOf(await readEvents()),
    forceUnits: host.readState().forceUnits ?? {},
    gameMasterId: host.hostPlayerId,
  });
  if (!decided.ok || decided.unchanged) return decided;
  const outcome = await host.commitEvents([
    {
      type: 'MissionForceChosen',
      campaignId: host.campaignId,
      authorPlayerId: input.actorId,
      ts: nowIso(),
      scope: 'campaign',
      payload: input.pick,
    },
  ]);
  if (outcome.kind === 'lost-race') return { ok: false, reason: 'lost-race' };
  return outcome.kind === 'committed' ? decided : throwCommitFailure(outcome);
}

class CampaignMissionLaunchRefusal extends Error {
  readonly status = 409;
  constructor(
    readonly code:
      | 'COOP_MISSION_INVALID_SESSION'
      | 'COOP_MISSION_LEGACY_RECEIPT'
      | 'COOP_MISSION_JOURNAL_REQUIRED'
      | 'COOP_MISSION_STALE_HEAD',
  ) {
    super(code);
    this.name = 'CampaignMissionLaunchRefusal';
  }
}

/** Server-only producer: commit the launch a persisted receipt records. */
export async function announceMissionLaunchedLocked(
  host: ICampaignMatchHostLockedContext,
  meta: IMatchMeta,
): Promise<readonly ICampaignEvent[]> {
  const receipt = meta.coopMission;
  if (host.isClosed() || receipt?.campaignId !== host.campaignId) {
    throw new CampaignMissionLaunchRefusal('COOP_MISSION_INVALID_SESSION');
  }
  if (receipt.deployingPlayerIds === undefined) {
    throw new CampaignMissionLaunchRefusal('COOP_MISSION_LEGACY_RECEIPT');
  }
  if (!host.eventStore.appendCommandBatch) {
    throw new CampaignMissionLaunchRefusal('COOP_MISSION_JOURNAL_REQUIRED');
  }
  const outcome = await host.commitEvents(
    [
      {
        type: 'CampaignMissionLaunched',
        campaignId: host.campaignId,
        authorPlayerId: host.hostPlayerId,
        ts: new Date().toISOString(),
        scope: 'campaign',
        payload: {
          missionId: receipt.missionId,
          missionMatchId: meta.matchId,
          acceptedHead: receipt.acceptedHead,
          deployingPlayerIds: receipt.deployingPlayerIds,
        },
      },
    ],
    {
      commandId: `campaign-mission-launched:${host.campaignId}:${meta.matchId}`,
      intentFingerprint: receipt.requestFingerprint,
    },
  );
  if (outcome.kind === 'lost-race') {
    throw new CampaignMissionLaunchRefusal('COOP_MISSION_STALE_HEAD');
  }
  return outcome.kind === 'committed'
    ? outcome.events
    : throwCommitFailure(outcome);
}
