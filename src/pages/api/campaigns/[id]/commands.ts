/**
 * /api/campaigns/[id]/commands — the source command endpoint.
 *
 * One POST carries one intent and one stable command id. The pipeline
 * validates it against the projected stream, appends atomically, and
 * acknowledges with the state replayed after the commit.
 *
 * Status codes carry the distinction the pipeline works to preserve:
 *
 *   422  the campaign cannot do this (funds, standing, target)
 *   409  authority blocked, or another writer got there first
 *   200  committed, or a retried command that already committed
 *   500  the stream did not replay to the state the source derived
 *
 * A caller that saw one code for all of these would retry the ones that
 * can never succeed and give up on the ones that would.
 *
 * THE ACTOR IS THE VERIFIED CALLER. The command's author comes from the
 * bearer token. An author taken from the request body would let anyone
 * who can reach this route append to a campaign's journal wearing another
 * participant's identity, and a forgeable attribution makes every later
 * audit of the campaign worthless. A body carrying `authorPlayerId` is
 * REFUSED rather than silently stripped: a client sending it would
 * otherwise go on believing it had attributed the command.
 *
 * The seat gate is `isActiveCampaignSeat`, not the GM-only predicate the
 * share surface uses. Commanding is what every participant does; only a
 * stranger is refused. A campaign with no co-op session has no seats, so
 * this route refuses every caller on one - which is correct here and is
 * the single-player boundary, not a gap to paper over with a weaker gate.
 *
 * While a co-op host holds the campaign the command runs through that host,
 * under the admission its socket applies: see `runThroughLiveHost`.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import type { ICampaignJournalEnvelope } from '@/lib/campaign/sync/JournalCampaignEventStore';
import type { ICampaignIntent } from '@/types/campaign/CampaignSync';

import { refuseCampaignLifecycle } from '@/api-routes/campaignLifecycleGate';
import { runThroughLiveHost } from '@/api-routes/liveCampaignCommand';
import {
  initializeApiDatabase as initCampaignDb,
  rejectMissingQueryString as readCampaignId,
  sendCaughtApiError as sendCampaignError,
} from '@/api-routes/routeHelpers';
import { executeCampaignCommand } from '@/lib/campaign/authority/campaignCommandPipeline';
import { checkCampaign } from '@/lib/campaign/authority/campaignHealth';
import { expectedScopeForCampaign } from '@/lib/campaign/authority/campaignSessionScope';
import { isSourceCommandId } from '@/lib/events/journal/SourceCommandIds';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { authenticateRequest } from '@/lib/multiplayer/server/auth';
import { getCampaignHostRegistry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  isActiveCampaignGm,
  isActiveCampaignSeat,
} from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { parseCampaignIntent } from '@/types/campaign/campaignSyncSchemas';

interface CommandBody {
  readonly intent: ICampaignIntent;
  readonly commandId: string;
  /**
   * The journal revision the client believes it is writing against.
   *
   * Optional, and absent means "I make no claim about the head" - exactly
   * what the pipeline's own field means, so a client that never learned
   * the revision keeps working. A client that DOES name one gets the
   * stale-head refusal instead of a silent commit against a head it
   * never saw.
   */
  readonly expectedRevision?: number;
}

/** The message a malformed revision claim is refused with. */
const EXPECTED_REVISION_REFUSAL =
  'expectedRevision must be absent or a non-negative integer';

/**
 * A revision claim this route will pass on, or nothing at all.
 *
 * REFUSED, NEVER DROPPED. A client that sent `"3"`, `1.5` or `-1` believing it
 * had pinned the head would otherwise have its claim ignored and its overwrite
 * serialized, and silence would let a stale client go on believing something
 * the server never agreed to. `null` is a value a JSON client reaches for when
 * it means "none", and it is refused for the same reason: omit the field.
 */
function isValidExpectedRevision(value: unknown): value is number | undefined {
  return (
    value === undefined ||
    (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0)
  );
}

/** Narrow guard for the fields this route itself depends on. */
function isValidCommandBody(value: unknown): value is CommandBody {
  if (typeof value !== 'object' || value === null) return false;
  const body = value as Partial<CommandBody>;
  if (typeof body.commandId !== 'string' || body.commandId.trim() === '') {
    return false;
  }
  if (!isValidExpectedRevision(body.expectedRevision)) return false;
  const intent = body.intent as Partial<ICampaignIntent> | undefined;
  return (
    typeof intent === 'object' &&
    intent !== null &&
    typeof intent.kind === 'string' &&
    typeof intent.campaignId === 'string'
  );
}

/** Whether the guard above refused this body over its revision claim. */
function namesABadRevision(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  return !isValidExpectedRevision(
    (value as Record<string, unknown>).expectedRevision,
  );
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
): Promise<void> {
  if (!initCampaignDb(res)) return;

  const id = readCampaignId(req, res, 'id', 'missing or invalid campaign id');
  if (!id) return;

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'method not allowed' });
    return;
  }

  const body = req.body as unknown;
  if (!isValidCommandBody(body)) {
    // The field is named when it is the thing that was wrong: a client
    // told only "invalid request body" would look at its intent.
    res.status(400).json({
      error: namesABadRevision(body)
        ? EXPECTED_REVISION_REFUSAL
        : 'missing or invalid request body',
    });
    return;
  }
  if (body.intent.campaignId !== id) {
    res.status(400).json({ error: 'intent campaignId does not match url id' });
    return;
  }

  // Identity BEFORE the contract complaint below: an anonymous caller
  // learns only that it must authenticate, never how the body is shaped.
  const auth = await authenticateRequest(
    req,
    undefined,
    expectedScopeForCampaign(id),
  );
  if (!auth.ok) {
    res.status(401).json({ error: `Unauthorized: ${auth.reason}` });
    return;
  }
  const refuseSeat = (): void =>
    res.status(403).json({
      error: 'cannot command this campaign',
      reason: 'not-campaign-participant',
    });
  if (!isActiveCampaignSeat(id, auth.playerId)) {
    refuseSeat();
    return;
  }
  if (isSourceCommandId(body.commandId)) {
    res.status(400).json({
      error: 'Choose a command id outside the source’s reserved prefixes.',
      reason: 'reserved-command-id',
    });
    return;
  }
  // After identity and the seat, before any complaint about the body: the
  // accept-contract command copies the stored offer, so a reader that cannot
  // process the stored contracts must not command this campaign.
  const stored = readCampaign(id);
  if (
    stored.kind === 'ok' &&
    refuseCampaignLifecycle(req, res, {
      operation: 'write',
      bodies: [{ source: 'stored', body: stored.record.body }],
    })
  ) {
    return;
  }
  if ((req.body as Record<string, unknown>).authorPlayerId !== undefined) {
    res.status(400).json({
      error: 'the command author is taken from the bearer token',
      reason: 'author-not-accepted',
    });
    return;
  }

  // The whole intent, payload included, is parsed against the intent schema
  // before anything reads it. The guard above checks only the
  // envelope, so a HireOffer could otherwise carry a forged recruit or price
  // that a validator might one day read. After identity, like the other
  // contract complaints, so an anonymous caller learns nothing of the shape.
  const intent = parseCampaignIntent(body.intent);
  if (intent === null) {
    res.status(400).json({
      error: 'intent does not match its declared kind',
      reason: 'malformed-intent',
    });
    return;
  }

  try {
    const journal = new SQLiteEventJournal<ICampaignJournalEnvelope>(
      getSQLiteService().getDatabase(),
      () => new Date().toISOString(),
    );
    const { damage, hasLog } = checkCampaign(id);
    if (damage) {
      res.status(409).json({ kind: 'blocked', reason: damage.reason });
      return;
    }

    const result = await runThroughLiveHost(
      { campaignId: id, actor: auth.playerId, intent },
      async () => (await journal.getCommandReceipt(body.commandId)) !== null,
      () => {
        // Use the current room's host. A player can have a GM seat left
        // over from another session of this campaign.
        const live = getCampaignHostRegistry().liveEntryFor(id);
        const isGm = live
          ? live.hostPlayerId === auth.playerId
          : isActiveCampaignGm(id, auth.playerId);
        return executeCampaignCommand(
          {
            journal,
            authority: { kind: hasLog ? 'journal' : 'snapshot' },
            replyTo: { participantId: auth.playerId, isGm },
          },
          {
            campaignId: id,
            intent,
            authorPlayerId: auth.playerId,
            commandId: body.commandId,
            ts: new Date().toISOString(),
            // Passed through unchanged, undefined included: the pipeline
            // reads an absent claim as "at head".
            expectedRevision: body.expectedRevision,
          },
        );
      },
    );

    switch (result.kind) {
      case 'not-seated':
        refuseSeat();
        return;
      case 'committed':
        res.status(200).json({
          kind: 'committed',
          events: result.events,
          state: result.state,
        });
        return;
      case 'duplicate':
        // A retry is not a failure. The command committed once, which is
        // exactly what the caller wanted.
        res
          .status(200)
          .json({ kind: 'duplicate', commandId: result.commandId });
        return;
      case 'rejected':
        res.status(422).json({ kind: 'rejected', reason: result.reason });
        return;
      case 'blocked':
        res.status(409).json({
          kind: 'blocked',
          reason: result.reason,
          recoveryAction: result.recoveryAction,
          // Same head field the launch refusal emits, plus the
          // recoveryAction the socket already uses. A rebuild names both;
          // a configuration block names neither a head nor an action.
          ...(result.activeHead !== undefined
            ? { activeHead: result.activeHead }
            : {}),
        });
        return;
      case 'conflict':
        // The whole conflict, not a fragment of it: why, where the head
        // actually is, what to do next, and which fields collided. A
        // client handed only sequence numbers can do nothing but retry
        // blindly.
        res.status(409).json({
          kind: 'conflict',
          reason: result.reason,
          head: result.head,
          recoveryAction: result.recoveryAction,
          conflictingFields: result.conflictingFields,
          expectedSequence: result.expectedSequence,
          actualSequence: result.actualSequence,
        });
        return;
      case 'invalidated-artifact':
        // Same 409 as conflict: nothing was appended. The body is the
        // sealed branch and revision, not a reason string, so the
        // client can name which correction made this id stale.
        res.status(409).json({
          kind: 'invalidated-artifact',
          artifactKind: result.artifactKind,
          artifactId: result.artifactId,
          branchId: result.branchId,
          revision: result.revision,
        });
        return;
      case 'offer-not-durable':
        // 409, not 422: the campaign did not break a rule. The offer this
        // command names has not reached the source record yet, which an
        // acknowledged save fixes - so the client must be able to tell
        // this apart from a rules refusal it can never retry past.
        res.status(409).json({
          kind: 'offer-not-durable',
          contractId: result.contractId,
          reason: result.reason,
        });
        return;
      case 'divergent':
        res.status(500).json({
          kind: 'divergent',
          expectedDigest: result.expectedDigest,
          actualDigest: result.actualDigest,
        });
        return;
      default: {
        const exhaustive: never = result;
        void exhaustive;
        res.status(500).json({ error: 'unhandled command result' });
      }
    }
  } catch (error) {
    sendCampaignError(res, error, 'failed to execute campaign command');
  }
}
