/**
 * `POST /api/campaigns/:id/launch-authority` - may this launch proceed,
 * and with whose forces (umbrella task 10.3).
 *
 * The browser cannot answer either question. It has no SQLite, so it
 * cannot read the branch store or the durable force claims, and it must
 * not be trusted to decide whether its own view is current. So it sends
 * the head it is holding and the authority answers.
 *
 * WHY THE CLIENT SENDS A HEAD IT WAS GIVEN EARLIER. The head is read once
 * when the campaign page hydrates and held on launch state; the launch
 * sends THAT head, not a freshly read one. Reading it immediately before
 * launching would make the comparison vacuous - it would always match.
 * The gap between hydration and launch is exactly the window in which
 * another client can advance the campaign, and catching that is the
 * point.
 *
 * THE SINGLE-PLAYER PATH HAS NO OWNED FORCES, and that is not a
 * degradation. Force claims are keyed by session, and a campaign with no
 * co-op session has none; running one through owned-force materialization
 * would refuse every launch with `UNOWNED_SLOT`. A body without a
 * `sessionId` therefore gets its head validated and nothing else, which
 * leaves the flat-roster launch exactly as it is today.
 *
 * After the head resolves, the N+1 progression gate runs here (17.3-b)
 * so a candidate branch, a pending correction, or a behind cursor
 * refuses the launch. AdvanceDay still uses refuseUnconvergedProgression.
 *
 * With the receipt port installed and a session in the body (P2CG1E),
 * this graph prepares its own P2CB launch view outside SQL and
 * revalidates it inside the same read transaction instead: accepted
 * application receipts, not numeric cursors, decide convergence.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import type {
  IOwnedForceMaterializationInput,
  OwnedForceMaterializationResult,
  OwnedMissionContext,
} from '@/lib/campaign/encounter/campaignOwnedForceMaterialization';
import type {
  IActiveBranchHead,
  IExpectedBranchHead,
} from '@/lib/events/journal/EventHistoryExpectedHead';
import type { AssignedDesignUnit } from '@/types/campaign/AssignedDesign';

import {
  campaignLaunchUsesReceipts,
  evaluateCampaignLaunchProgression,
  resolveCampaignLaunchProgressionReaders,
  toCampaignLaunchProgressionRefusal,
  toCampaignLaunchReceiptRefusal,
  type CampaignLaunchProgressionRefusalBody,
  type ICampaignLaunchReceiptRefusalBody,
} from '@/api-routes/campaignLaunchProgressionGate';
import {
  initializeApiDatabase,
  rejectMissingQueryString,
  rejectUnexpectedMethod,
  sendCaughtApiError,
} from '@/api-routes/routeHelpers';
import { TACTICAL_SLOT_PLACEHOLDERS } from '@/lib/campaign/authority/campaignCreationCheckpoint';
import {
  campaignLaunchHeadPorts,
  campaignStreamRef,
  resolveCampaignLaunchHead,
} from '@/lib/campaign/authority/campaignLaunchHead';
import { materializeOwnedPlayerForces } from '@/lib/campaign/encounter/campaignOwnedForceMaterialization';
import { validateExpectedBranchHead } from '@/lib/events/journal/EventHistoryExpectedHead';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { getCampaignHostRegistry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import {
  createDurableCampaignLaunchView,
  createDurableCampaignProgressionReaders,
} from '@/lib/multiplayer/server/campaignProgressionReaders.durable';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  listCampaignSessionForceClaims,
  readCampaignSessionForceHolder,
  readCampaignSessionForcesHeldBy,
} from '@/services/campaignPersistence/CampaignSessionForceClaimStore';
import { listActiveCampaignSessionParticipants } from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import { readAssignedDesign } from '@/services/campaignPersistence/readAssignedDesign';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getUnitRepository } from '@/services/units/UnitRepository';
import { getVersionRepository } from '@/services/units/VersionRepository';

export type CampaignLaunchAuthorityResponse =
  /** Head is current; no co-op session, so no owned forces to resolve. */
  | { readonly kind: 'current'; readonly head: IActiveBranchHead }
  | Extract<OwnedForceMaterializationResult, { kind: 'materialized' }>
  | { readonly kind: 'no-authoritative-stream' };

type ResponseBody =
  | CampaignLaunchAuthorityResponse
  | Extract<OwnedForceMaterializationResult, { kind: 'refused' }>
  | CampaignLaunchProgressionRefusalBody
  | ICampaignLaunchReceiptRefusalBody
  | { readonly error: string };

interface IRequestBody {
  readonly expectedHead: IExpectedBranchHead;
  readonly missionId: string;
  readonly sessionId?: string;
}

/**
 * Validate the body this route depends on. The expected head is checked
 * field by field: a head carrying a stringly revision is not a head that
 * needs coercing, it is a caller this route does not understand, and
 * coercing it would feed a fabricated number into the comparison.
 */
function parseBody(value: unknown): IRequestBody | null {
  if (typeof value !== 'object' || value === null) return null;
  const body = value as Record<string, unknown>;
  if (
    Object.keys(body).some(
      (key) => !['expectedHead', 'missionId', 'sessionId'].includes(key),
    )
  )
    return null;
  const head = body.expectedHead;
  if (typeof head !== 'object' || head === null) return null;
  if (
    Object.keys(head).some(
      (key) => !['branchId', 'revision', 'effectiveGeneration'].includes(key),
    )
  )
    return null;
  const { branchId, revision, effectiveGeneration } = head as Record<
    string,
    unknown
  >;
  if (typeof branchId !== 'string' || branchId.length === 0) return null;
  if (typeof revision !== 'number' || !Number.isFinite(revision)) return null;
  if (
    typeof effectiveGeneration !== 'number' ||
    !Number.isFinite(effectiveGeneration)
  ) {
    return null;
  }
  if (typeof body.missionId !== 'string' || body.missionId.length === 0) {
    return null;
  }
  if (body.sessionId !== undefined && typeof body.sessionId !== 'string') {
    return null;
  }
  return {
    expectedHead: { branchId, revision, effectiveGeneration },
    missionId: body.missionId,
    ...(typeof body.sessionId === 'string'
      ? { sessionId: body.sessionId }
      : {}),
  };
}

function readMissionContext(
  input: IOwnedForceMaterializationInput,
): OwnedMissionContext {
  const claims = listCampaignSessionForceClaims(
    input.campaignId,
    input.sessionId,
  ).filter((claim) => claim.missionId === input.missionId);
  const entry = getCampaignHostRegistry().get(input.sessionId);
  // Even a revoked member proves this was a signed session, not a legacy
  // slot-only session. Losing claims or revoking members cannot restore slots.
  const hasSignedMembership =
    getSQLiteService()
      .getDatabase()
      .prepare(
        `SELECT 1 FROM campaign_session_participant
         WHERE campaign_id = ? AND session_id = ?
           AND participant_id NOT IN (?, ?) LIMIT 1`,
      )
      .get(input.campaignId, input.sessionId, ...TACTICAL_SLOT_PLACEHOLDERS) !==
    undefined;
  if (
    !entry &&
    !hasSignedMembership &&
    claims.every((claim) =>
      TACTICAL_SLOT_PLACEHOLDERS.includes(claim.participantId),
    )
  ) {
    return { kind: 'legacy' };
  }
  // This read door never recovers a host.
  if (
    !entry ||
    entry.host.isClosed() ||
    entry.campaignId !== input.campaignId ||
    entry.matchId !== input.sessionId
  ) {
    return { kind: 'unavailable' };
  }
  return {
    kind: 'signed',
    records: entry.getParticipationRecords(input.missionId),
    members: listActiveCampaignSessionParticipants(
      input.campaignId,
      input.sessionId,
    ),
    state: entry.host.getState(),
  };
}

/** The durable owned-force ports. Only reachable with SQLite present. */
function ownedForcePorts(currentRevision: number) {
  return {
    validateHead: (
      campaignId: string,
      revision: number,
      expected: IExpectedBranchHead,
    ) =>
      validateExpectedBranchHead(
        new SQLiteEventHistoryBranchStore(getSQLiteService().getDatabase()),
        campaignStreamRef(campaignId),
        revision,
        expected,
      ),
    readForcesHeldBy: readCampaignSessionForcesHeldBy,
    readForceHolder: readCampaignSessionForceHolder,
    readMissionContext,
    readCampaign,
    resolveCustomUnit: (unitRef: string) =>
      getUnitRepository().getById(unitRef),
    resolveCustomUnitVersion: (unitRef: string, version: number) =>
      getVersionRepository().getVersion(unitRef, version),
    readAssignedDesign: (campaignId: string, unit: AssignedDesignUnit) =>
      readAssignedDesign(campaignId, unit),
    currentRevision,
  };
}

/**
 * This graph's own view, prepared outside SQL. A foreign entry's view is
 * never adopted; no view (no campaign database) fails closed below.
 */
async function prepareReceiptLaunch(campaignId: string, sessionId: string) {
  const view = createDurableCampaignLaunchView();
  const prepared = await view?.prepare({ campaignId, sessionId });
  return { view, prepared };
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<ResponseBody>,
): Promise<void> {
  if (rejectUnexpectedMethod(req, res, ['POST'])) return;
  if (!initializeApiDatabase(res)) return;

  const id = rejectMissingQueryString(
    req,
    res,
    'id',
    'missing or invalid campaign id',
  );
  if (!id) return;

  const body = parseBody(req.body as unknown);
  if (!body) {
    res.status(400).json({ error: 'missing or invalid request body' });
    return;
  }

  try {
    const receipt = campaignLaunchUsesReceipts(
      getCampaignHostRegistry().applicationReceipts !== null,
      body.sessionId,
    )
      ? await prepareReceiptLaunch(id, body.sessionId)
      : null;
    // The live session is only read here; this door never recovers a host.
    const live =
      receipt === null && body.sessionId !== undefined
        ? getCampaignHostRegistry().get(body.sessionId)
        : undefined;
    const converged =
      live?.campaignId === id && !live.host.isClosed()
        ? await live.syncSession.convergedParticipants()
        : undefined;
    // One read snapshot binds head, progression, membership, claims and roster.
    // Mission creation independently re-admits this same expected head later.
    getSQLiteService()
      .getDatabase()
      .transaction(() => {
        const head = resolveCampaignLaunchHead(campaignLaunchHeadPorts(), id);
        if (head.kind === 'campaign-not-found') {
          res.status(404).json({ error: 'not found' });
          return;
        }
        if (head.kind === 'no-authoritative-stream') {
          res.status(200).json({ kind: 'no-authoritative-stream' });
          return;
        }

        const activeHead = {
          branchId: head.branchId,
          revision: head.revision,
          effectiveGeneration: head.effectiveGeneration,
        };
        if (receipt !== null) {
          const verdict =
            receipt.view && receipt.prepared
              ? receipt.view.revalidate(
                  getSQLiteService().getDatabase(),
                  receipt.prepared,
                )
              : ({ kind: 'refused', reason: 'evidence-unavailable' } as const);
          if (verdict.kind !== 'ready') {
            res
              .status(409)
              .json(toCampaignLaunchReceiptRefusal(verdict, activeHead));
            return;
          }
        }
        // N+1 gate after the head is known, before any launch proceeds.
        // Session-free: durable readers + cursor rows, not a host entry.
        const gate =
          receipt !== null
            ? null
            : evaluateCampaignLaunchProgression({
                campaignId: id,
                sessionId: body.sessionId,
                requiredRevision: head.revision,
                readers: resolveCampaignLaunchProgressionReaders(
                  createDurableCampaignProgressionReaders,
                ),
                converged,
              });
        if (gate !== null && !gate.ok) {
          res
            .status(409)
            .json(toCampaignLaunchProgressionRefusal(gate, activeHead));
          return;
        }

        const ports = ownedForcePorts(head.revision);
        if (body.sessionId === undefined) {
          // Head-only gate: validate and stop. No session means no claims.
          const verdict = ports.validateHead(
            id,
            head.revision,
            body.expectedHead,
          );
          if (verdict.kind === 'refused') {
            res.status(409).json({
              kind: 'refused',
              code: verdict.code,
              reason: `launch head is stale (${verdict.code})`,
              activeHead: verdict.activeHead,
              resyncAction: verdict.resyncAction,
            });
            return;
          }
          res.status(200).json({ kind: 'current', head: verdict.activeHead });
          return;
        }

        const owned = materializeOwnedPlayerForces(ports, {
          campaignId: id,
          sessionId: body.sessionId,
          missionId: body.missionId,
          currentRevision: head.revision,
          expectedHead: body.expectedHead,
          materializedAt: new Date().toISOString(),
        });
        res.status(owned.kind === 'refused' ? 409 : 200).json(owned);
      })();
  } catch (error) {
    sendCaughtApiError(res, error, 'failed to resolve launch authority');
  }
}
