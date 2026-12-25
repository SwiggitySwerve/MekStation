/**
 * `POST /api/encounters/:id/hosted-link` - link a repository encounter to the
 * accepted hosted co-op mission match that fights it (complete-encounters-
 * without-page 4.1).
 *
 * The browser cannot reach the SQLite encounter service, and it must not mint
 * a second local session for a battle the server hosts. It names the accepted
 * match; the server re-authenticates the current GM bearer, reads every
 * setting from the durable match, and writes one immutable link while marking
 * the encounter Launched. A retry of the same accepted link succeeds without a
 * write. If the match already ended, the linked encounter completes and its
 * replay is saved here, because match completion ran before this link existed.
 * A link also announces the launch to the guests, for a launch whose create
 * could not.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import type {
  IMatchMeta,
  IMatchStore,
} from '@/lib/multiplayer/server/IMatchStore';

import {
  initializeApiDatabase,
  rejectMissingQueryString,
  rejectUnexpectedMethod,
} from '@/api-routes/routeHelpers';
import { rejectUnlessSameHost } from '@/lib/api/sameHostGuard';
import {
  API_MUTATION_RATE_LIMIT,
  applySecurityHeaders,
  clientRateLimitKey,
  parseBody,
  rateLimit,
  rejectRateLimited,
} from '@/lib/api/security';
import { isCoopMissionMatchId } from '@/lib/campaign/coop/coopMissionMatchId';
import {
  HostedEncounterLinkBodySchema,
  type HostedEncounterLinkBody,
  type IHostedEncounterLinkReply,
} from '@/lib/campaign/coop/hostedEncounterLinkRequest';
import { authenticateRequest } from '@/lib/multiplayer/server/auth';
import {
  getCampaignHostRegistry,
  type ICampaignHostRegistryEntry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import {
  CoopMissionRefusal,
  requireCoopMissionMember,
} from '@/lib/multiplayer/server/coopMissionAdmission';
import { getDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';
import { isMatchNotFound } from '@/lib/multiplayer/server/IMatchStore';
import { completeHostedEncounterIfEnded } from '@/lib/multiplayer/server/matchCompletion';
import { retryMatchReplay } from '@/lib/multiplayer/server/publishMatchReplay';
import { validateContractLaunchLinkage } from '@/services/encounter/EncounterLifecycle';
import { getEncounterRepository } from '@/services/encounter/EncounterRepository';
import { linkHostedEncounter } from '@/services/encounter/HostedEncounterLink';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { EncounterStatus } from '@/types/encounter';
import { logger } from '@/utils/logger';

interface IRefusal {
  readonly success: false;
  readonly error: string;
  readonly code: string;
}

type Reply = IHostedEncounterLinkReply | IRefusal | { error: string };

class HostedLinkRefusal extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

async function readMatch(
  store: IMatchStore,
  matchId: string,
): Promise<IMatchMeta | null> {
  try {
    return await store.getMatchMeta(matchId);
  } catch (error) {
    if (isMatchNotFound(error)) return null;
    throw error;
  }
}

const nullable = (value: string | null | undefined): string | null =>
  value ?? null;

/** The durable match must be this exact co-op mission, hosted by the caller. */
function requireAcceptedMission(
  meta: IMatchMeta | null,
  body: HostedEncounterLinkBody,
  actorId: string,
): asserts meta is IMatchMeta & {
  coopMission: NonNullable<IMatchMeta['coopMission']>;
} {
  if (!meta || meta.matchId !== body.missionMatchId)
    throw new HostedLinkRefusal(404, 'HOSTED_LINK_MATCH_NOT_FOUND');
  const mission = meta.coopMission;
  if (!mission)
    throw new HostedLinkRefusal(409, 'HOSTED_LINK_NOT_COOP_MISSION');
  if (
    mission.campaignId !== body.campaignId ||
    mission.sessionId !== body.sessionId ||
    mission.missionId !== body.missionId ||
    nullable(meta.config.contractId) !== body.contractId ||
    nullable(meta.config.scenarioId) !== body.scenarioId
  )
    throw new HostedLinkRefusal(409, 'HOSTED_LINK_IDENTITY_MISMATCH');
  if (meta.hostPlayerId !== actorId || !meta.playerIds.includes(actorId))
    throw new HostedLinkRefusal(403, 'HOSTED_LINK_HOST_REQUIRED');
}

/**
 * The caller must still be the live session's GM and an active member.
 * Returns that session's registry entry.
 */
async function requireCurrentGm(
  body: HostedEncounterLinkBody,
  actorId: string,
): Promise<ICampaignHostRegistryEntry> {
  const entry = await getCampaignHostRegistry().getOrCreate(body.sessionId);
  if (!entry || entry.campaignId !== body.campaignId || entry.host.isClosed())
    throw new HostedLinkRefusal(409, 'HOSTED_LINK_INVALID_SESSION');
  if (entry.hostPlayerId !== actorId)
    throw new HostedLinkRefusal(403, 'HOSTED_LINK_HOST_REQUIRED');
  requireCoopMissionMember(body, actorId);
  return entry;
}

function refuse(
  res: NextApiResponse<Reply>,
  status: number,
  code: string,
  error: string = code,
): void {
  res.status(status).json({ success: false, error, code });
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<Reply>,
): Promise<void> {
  applySecurityHeaders(res);
  if (rejectUnlessSameHost(req, res)) return;
  if (rejectUnexpectedMethod(req, res, ['POST'])) return;
  const encounterId = rejectMissingQueryString(
    req,
    res,
    'id',
    'Missing or invalid encounter ID',
  );
  if (!encounterId) return;
  const body = parseBody(HostedEncounterLinkBodySchema, req, res);
  if (!body) return;
  const linkage = validateContractLaunchLinkage(body);
  if (linkage) return refuse(res, 400, 'HOSTED_LINK_INVALID_LINKAGE', linkage);
  const limit = rateLimit(
    clientRateLimitKey(req, 'hosted-encounter-link'),
    API_MUTATION_RATE_LIMIT,
  );
  if (!limit.ok) {
    rejectRateLimited(res, limit);
    return;
  }
  const auth = await authenticateRequest(req);
  if (!auth.ok) {
    res.status(401).json({ error: `Unauthorized: ${auth.reason}` });
    return;
  }
  // Only the mission-id owner's format can name a hosted mission match.
  if (!isCoopMissionMatchId(body.missionMatchId))
    return refuse(res, 400, 'HOSTED_LINK_INVALID_MATCH_ID');
  if (!initializeApiDatabase(res)) return;

  try {
    const store = getDefaultMatchStore();
    const meta = await readMatch(store, body.missionMatchId);
    requireAcceptedMission(meta, body, auth.playerId);
    const entry = await requireCurrentGm(body, auth.playerId);
    const db = getSQLiteService().getDatabase();
    const result = linkHostedEncounter(
      db,
      {
        encounterId,
        matchId: meta.matchId,
        campaignId: meta.coopMission.campaignId,
        sessionId: meta.coopMission.sessionId,
        missionId: meta.coopMission.missionId,
        contractId: nullable(meta.config.contractId),
        scenarioId: nullable(meta.config.scenarioId),
        requestFingerprint: meta.coopMission.requestFingerprint,
      },
      { active: meta.status === 'active', config: meta.config },
    );
    if (result.kind === 'refused')
      return refuse(res, result.status, result.code, result.error);
    // A link written after the match ended completes here, by boot repair's rule.
    await completeHostedEncounterIfEnded(store, meta.matchId, db);
    // Idempotent: a launch the create already announced appends nothing.
    await entry.host.announceMissionLaunched(meta);
    // Its replay is named after the encounter, so it waited for this link.
    await retryMatchReplay(store, meta.matchId);
    const status =
      getEncounterRepository().getEncounterById(encounterId)?.status;
    res.status(200).json({
      success: true,
      id: encounterId,
      encounterId,
      gameSessionId: meta.matchId,
      status: status === EncounterStatus.Completed ? 'completed' : 'launched',
      linked: result.kind,
    });
  } catch (error) {
    if (error instanceof HostedLinkRefusal)
      return refuse(res, error.status, error.code);
    if (error instanceof CoopMissionRefusal)
      return refuse(res, error.status, error.code);
    // The announcement's refusal comes from the socket graph, so match its name.
    if (error instanceof Error && error.name === 'CampaignMissionLaunchRefusal')
      return refuse(res, 409, error.message);
    logger.error('[hosted-link] encounter link failed', error);
    refuse(res, 500, 'HOSTED_LINK_FAILED', 'Hosted encounter link failed');
  }
}
