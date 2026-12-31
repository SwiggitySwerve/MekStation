/**
 * Multiplayer Matches API - collection endpoints.
 *
 * `POST /api/multiplayer/matches` creates a new match. The host id is
 * always derived from the verified bearer token; any client-supplied
 * host id is ignored to prevent impersonation.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import { randomUUID } from 'node:crypto';

import type {
  IMatchConfig,
  IMatchMeta,
} from '@/lib/multiplayer/server/IMatchStore';
import type { IPlayerRef } from '@/types/multiplayer/Player';

import {
  refuseCoopStartOnDamagedCampaign,
  refuseCoopStartOnLifecycleCampaign,
} from '@/api-routes/campaignCoopLifecycleBlock';
import { matchSocketUrl } from '@/api-routes/multiplayerMatchReplies';
import { refuseNewerMatchData } from '@/api-routes/refuseNewerMatchData';
import { rejectUnexpectedMethod } from '@/api-routes/routeHelpers';
import {
  API_MUTATION_RATE_LIMIT,
  applySecurityHeaders,
  clientRateLimitKey,
  parseBody,
  rateLimit,
  rejectRateLimited,
} from '@/lib/api/security';
import {
  CreateCoopMissionMatchBodySchema,
  CreateMultiplayerMatchBodySchema,
  type CreateMultiplayerMatchBody,
} from '@/lib/api/securitySchemas';
import {
  CampaignCreationRefusedError,
  type ICampaignCreationCheckpointPorts,
  prepareCampaignCreationCheckpoint,
} from '@/lib/campaign/authority/campaignCreationCheckpoint';
import { campaignCreationCheckpointPorts } from '@/lib/campaign/authority/campaignCreationCheckpointPorts';
import { isCampaignJournalAuthorityEnabled } from '@/lib/campaign/sync/campaignJournalAuthorityEnabled';
import { authenticateRequest } from '@/lib/multiplayer/server/auth';
import {
  getCampaignHostRegistry,
  isCampaignHosted,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import { concealedRoster } from '@/lib/multiplayer/server/concealedRoster';
import { CoopMissionRefusal } from '@/lib/multiplayer/server/coopMissionAdmission';
import {
  createCoopMissionMatch,
  isCoopMissionBody,
} from '@/lib/multiplayer/server/coopMissionCreate';
import { rollCoopReinforcements } from '@/lib/multiplayer/server/coopReinforcementRoll';
import { hidesInformation } from '@/lib/multiplayer/server/fogMatchAdmission';
import { matchMetaFor } from '@/lib/multiplayer/server/fogMatchMeta';
import { getDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';
import { getDefaultPlayerStore } from '@/lib/multiplayer/server/InMemoryPlayerStore';
import { setAiSlot } from '@/lib/multiplayer/server/lobby/lobbyStateMachine';
import { getMatchHostRegistry } from '@/lib/multiplayer/server/MatchHostRegistry';
import { createMatchWithRoomCodeRetry } from '@/lib/multiplayer/server/matchRoomCodes';
import {
  admitMatchUnits,
  type IMatchUnitRefusal,
  MatchUnitsRefusedError,
} from '@/lib/multiplayer/server/matchUnitAdmission';
import { buildDefaultMatchUnitBootstrap } from '@/lib/multiplayer/server/matchUnitBootstrap';
import { sideAssignmentsOfSeats } from '@/lib/multiplayer/server/sideAssignments';
import { generateRoomCode } from '@/lib/p2p/roomCodes';
import { isCustomCombatReference } from '@/types/contracts/CustomCombatSnapshot';
import { STANDALONE_HOUSE_RULES } from '@/types/gameplay/HouseRules';
import {
  defaultSeats,
  defaultSeatsWithSpectatorHost,
  type IMatchSeat,
} from '@/types/multiplayer/Lobby';
import { importedBoardError } from '@/utils/gameplay/importedBoard';
import { logger } from '@/utils/logger';

interface ICreateMatchResponse {
  matchId: string;
  missionMatchId?: string;
  wsUrl: string;
  /** Wave 3b: 6-char invite code so the host can share the lobby. */
  roomCode?: string;
  meta: IMatchMeta;
}

interface IErrorResponse {
  error: string;
  code?: string;
  /** The units a new match cannot take, each with its reason. */
  units?: readonly IMatchUnitRefusal[];
}

const HOST_LOBBY_MATCH_LIMIT = 5;
const LOBBY_MATCH_TTL_MS = 24 * 60 * 60 * 1000;

function isExpiredLobbyMatch(createdAt: string, nowMs: number): boolean {
  const createdAtMs = Date.parse(createdAt);
  return (
    Number.isFinite(createdAtMs) && nowMs - createdAtMs > LOBBY_MATCH_TTL_MS
  );
}

async function countOpenHostLobbies(
  store: ReturnType<typeof getDefaultMatchStore>,
  hostPlayerId: string,
): Promise<number> {
  const nowMs = Date.now();
  const lobbies = await store.listMatches({ status: 'lobby' });
  let activeLobbyCount = 0;

  for (const lobby of lobbies) {
    if (lobby.hostPlayerId !== hostPlayerId) continue;
    if (isExpiredLobbyMatch(lobby.createdAt, nowMs)) {
      // A co-op campaign is not an abandoned lobby: it stays open, with its
      // invite, until its host ends it.
      if (!lobby.coopCampaign) await store.closeMatch(lobby.matchId);
      continue;
    }
    activeLobbyCount += 1;
  }

  return activeLobbyCount;
}

async function bootstrapHostProfile(
  hostPlayerId: string,
  publicKey: string,
  displayName: string | undefined,
): Promise<void> {
  try {
    await getDefaultPlayerStore().getOrCreatePlayer({
      playerId: hostPlayerId,
      publicKey,
      displayName: displayName ?? hostPlayerId,
    });
  } catch (e) {
    logger.warn('[matches] failed to bootstrap host profile', e);
  }
}

async function rejectOverCapacity(
  res: NextApiResponse<ICreateMatchResponse | IErrorResponse>,
  store: ReturnType<typeof getDefaultMatchStore>,
  hostPlayerId: string,
): Promise<boolean> {
  try {
    const activeLobbyCount = await countOpenHostLobbies(store, hostPlayerId);
    if (activeLobbyCount < HOST_LOBBY_MATCH_LIMIT) return false;
    res.status(429).json({
      error: `Match capacity exceeded: host already has ${activeLobbyCount} active lobby matches`,
      code: 'MATCH_CAPACITY_EXCEEDED',
    });
    return true;
  } catch (e) {
    res.status(500).json({
      error:
        e instanceof Error
          ? e.message
          : 'Failed to verify match creation capacity',
      code: 'MATCH_CAPACITY_CHECK_FAILED',
    });
    return true;
  }
}

function normalizePlayerIds(
  body: CreateMultiplayerMatchBody,
  hostPlayerId: string,
): string[] {
  const incomingPlayerIds = body.playerIds ?? [hostPlayerId];
  return incomingPlayerIds.includes(hostPlayerId)
    ? incomingPlayerIds
    : [hostPlayerId, ...incomingPlayerIds];
}

function buildLobbyPresentation(
  body: CreateMultiplayerMatchBody,
  hostPlayerId: string,
): { roomCode?: string; seats?: IMatchSeat[]; lobbyHost?: IPlayerRef } {
  if (!body.layout) return {};

  // A co-op GM takes no tactical seat unless the request asks for one.
  const hostSeatKind =
    body.hostSeatKind ??
    (body.coopCampaign === undefined ? 'human' : 'spectator');
  let seats =
    hostSeatKind === 'spectator'
      ? defaultSeatsWithSpectatorHost(body.layout)
      : defaultSeats(body.layout);
  if (body.aiSlots) {
    for (const slotId of body.aiSlots) {
      seats = setAiSlot(seats, slotId);
    }
  }

  const hostRef: IPlayerRef = {
    playerId: hostPlayerId,
    displayName: body.displayName ?? hostPlayerId,
  };
  const target = seats.find((s) => s.kind === hostSeatKind && !s.occupant);
  const own =
    body.hostSlots ??
    seats
      .filter((s) => s.kind === hostSeatKind && s.side === target?.side)
      .slice(0, body.config.unitsPerPlayer ?? 1)
      .map(({ slotId }) => slotId);
  const occupiedSeats = seats.map((s) =>
    own.includes(s.slotId)
      ? { ...s, occupant: hostRef, ready: hostSeatKind === 'spectator' }
      : s,
  );
  return {
    roomCode: generateRoomCode(),
    ...(own.length === 0 && body.displayName && { lobbyHost: hostRef }),
    seats: startsAtOnce(body, occupiedSeats)
      ? occupiedSeats.map((s) => ({ ...s, ready: true }))
      : occupiedSeats,
  };
}

/**
 * Whether nobody is left to invite: the host named the seats played at their
 * computer and the computer plays the rest. Such a match needs no lobby.
 */
function startsAtOnce(
  { hostSlots, config }: CreateMultiplayerMatchBody,
  seats: readonly IMatchSeat[] | undefined,
): boolean {
  return (
    hostSlots !== undefined &&
    hostSlots.length > 0 &&
    config.fogOfWar !== true &&
    seats !== undefined &&
    seats.every(({ kind, occupant }) => kind === 'ai' || occupant !== null)
  );
}

function buildMatchMeta(
  body: CreateMultiplayerMatchBody,
  hostPlayerId: string,
  playerIds: string[],
  unitBootstrap: IMatchMeta['unitBootstrap'],
): IMatchMeta {
  const presentation = buildLobbyPresentation(body, hostPlayerId);
  const now = new Date().toISOString();
  return {
    matchId: randomUUID(),
    hostPlayerId,
    playerIds,
    sideAssignments:
      body.sideAssignments ??
      (body.hostSlots && presentation.seats
        ? sideAssignmentsOfSeats(presentation.seats, unitBootstrap)
        : undefined) ??
      playerIds.map((pid, idx) => ({
        playerId: pid,
        side: idx === 0 ? 'player' : 'opponent',
      })),
    status: 'lobby',
    createdAt: now,
    updatedAt: now,
    config: {
      ...body.config,
      houseRules: STANDALONE_HOUSE_RULES,
      fogOfWar: body.config.fogOfWar ?? false,
    },
    layout: body.layout,
    ...presentation,
    unitBootstrap,
    coopCampaign: body.coopCampaign,
  };
}

/**
 * Checks the campaign creation checkpoint for a co-op host and returns its
 * writes, for the moment the host is ready. A refusal throws, so that the
 * caller closes the match; without durable ports there is nothing to write.
 */
async function prepareCoopCampaignAuthority(
  ports: ICampaignCreationCheckpointPorts | null,
  campaignId: string,
  matchId: string,
  hostPlayerId: string,
): Promise<(() => void) | undefined> {
  if (!ports) return undefined;
  const checkpoint = await prepareCampaignCreationCheckpoint(ports, {
    campaignId,
    sessionId: matchId,
    gmParticipantId: hostPlayerId,
    journalAuthorityEnabled: isCampaignJournalAuthorityEnabled(),
    committedAt: new Date().toISOString(),
  });
  if (checkpoint.kind === 'failed') {
    throw new CampaignCreationRefusedError(checkpoint.stage, checkpoint.reason);
  }
  return checkpoint.commit;
}

/** True when `error` says that the campaign is hosted, which is then sent. */
function sentCampaignHosted(res: NextApiResponse, error: unknown): boolean {
  if (!isCampaignHosted(error)) return false;
  res.status(409).json({ error: error.message, code: error.code });
  return true;
}

async function handler(
  req: NextApiRequest,
  res: NextApiResponse<ICreateMatchResponse | IErrorResponse>,
): Promise<void> {
  applySecurityHeaders(res);
  if (rejectUnexpectedMethod(req, res, ['POST'])) return;

  const board: unknown = req.body?.config?.board;
  const boardError = board ? importedBoardError(board) : undefined;
  if (boardError) {
    res.status(400).json({ error: boardError });
    return;
  }
  const body =
    req.body?.coopCampaign?.missionId !== undefined
      ? parseBody(CreateCoopMissionMatchBodySchema, req, res)
      : parseBody(CreateMultiplayerMatchBodySchema, req, res);
  if (!body) return;

  const limit = rateLimit(
    clientRateLimitKey(req, 'multiplayer-match-create'),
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
  const hostPlayerId = auth.playerId;
  // Fail closed before any match, seat or host exists (S1b; lifted by S6).
  if (
    body.coopCampaign &&
    (refuseCoopStartOnLifecycleCampaign(res, body.coopCampaign.campaignId) ||
      (await refuseCoopStartOnDamagedCampaign(
        res,
        body.coopCampaign.campaignId,
      )))
  ) {
    return;
  }
  // Opened here, so a refused match database is not reported as a failed mission.
  const store = getDefaultMatchStore();
  if (isCoopMissionBody(body)) {
    try {
      const rolled = await rollCoopReinforcements(body, hostPlayerId);
      if (rolled.length > 0) {
        // The players read the results; the host's next request starts the battle.
        (res as NextApiResponse).status(200).json({ rolled });
        return;
      }
      const meta = await createCoopMissionMatch(body, hostPlayerId);
      res.status(201).json({
        matchId: meta.matchId,
        missionMatchId: meta.matchId,
        wsUrl: matchSocketUrl(req, meta.matchId),
        meta: matchMetaFor(meta, hostPlayerId),
      });
    } catch (error) {
      if (error instanceof CoopMissionRefusal) {
        res
          .status(error.status)
          .json({ error: error.message, code: error.code });
      } else {
        logger.error('[matches] co-op mission creation failed', error);
        res.status(500).json({
          error: 'Mission creation failed',
          code: 'COOP_MISSION_STORE_FAILURE',
        });
      }
    }
    return;
  }
  // With hidden information the players choose their own units in the lobby.
  const choosesInLobby =
    body.config.fogOfWar === true && body.layout && !body.coopCampaign;
  let units: IMatchMeta['unitBootstrap'];
  try {
    if (!choosesInLobby)
      units = body.unitBootstrap
        ? await admitMatchUnits(
            body.unitBootstrap,
            body.config.environmentalConditions,
            { secret: hidesInformation(body.config) },
          )
        : buildDefaultMatchUnitBootstrap(body.layout, body.config.mapRadius);
    // Only after admission, so a refusal names the id the client sent.
    if (body.config.fogOfWar && units) {
      units = concealedRoster(units);
    }
  } catch (error) {
    if (!(error instanceof MatchUnitsRefusedError)) throw error;
    res.status(400).json({
      error: error.message,
      code: 'UNSUPPORTED_BATTLE_UNIT',
      units: error.units,
    });
    return;
  }

  await bootstrapHostProfile(hostPlayerId, auth.publicKey, body.displayName);
  if (await rejectOverCapacity(res, store, hostPlayerId)) return;

  const playerIds = normalizePlayerIds(body, hostPlayerId);
  const ports = body.coopCampaign ? campaignCreationCheckpointPorts() : null;
  let meta: IMatchMeta = {
    ...buildMatchMeta(body, hostPlayerId, playerIds, units),
    ...(ports && { coopOpensWithSeat: true }),
  };

  let release = (): void => undefined;
  if (body.coopCampaign) {
    try {
      release = await getCampaignHostRegistry().reserveStart(
        body.coopCampaign.campaignId,
        hostPlayerId,
      );
    } catch (error) {
      if (sentCampaignHosted(res, error)) return;
      throw error;
    }
  }
  try {
    meta = await createMatchWithRoomCodeRetry(store, meta);
    // A saved design is read when the battle's opening is stored, so it opens
    // now: a later edit or delete of the design does not reach this match.
    const starts = startsAtOnce(body, meta.seats);
    if (
      starts ||
      units?.some(({ unitRef }) => isCustomCombatReference(unitRef))
    ) {
      if (!(await getMatchHostRegistry().getOrCreate(meta.matchId)))
        throw new Error('The battle could not be opened');
    }
    // As a launch from the lobby: the code stops being an invitation, and the
    // client goes on using it to find its way back to this match.
    if (starts)
      await store.updateMatchMeta(meta.matchId, {
        status: 'active',
        roomCode: null,
      });
    if (body.coopCampaign) {
      if (!meta.roomCode) {
        throw new Error('Co-op campaign registration requires a room code');
      }
      // Umbrella 10.1: every authority piece the campaign depends on
      // commits BEFORE the 201, and as the last step: whoever holds the seat
      // may command the campaign. A failure before it, a stop included,
      // leaves a match that `coopOpensWithSeat` keeps closed.
      const { matchId } = meta;
      const { campaignId } = body.coopCampaign;
      await getCampaignHostRegistry().register(
        matchId,
        {
          campaignId,
          hostPlayerId,
          roomCode: meta.roomCode,
          state: body.coopCampaign.state,
          arbitrationMode: body.coopCampaign.arbitrationMode,
        },
        {
          prepare: () =>
            prepareCoopCampaignAuthority(
              ports,
              campaignId,
              matchId,
              hostPlayerId,
            ),
        },
      );
    }
  } catch (e) {
    // A co-op session that is only closed could still be opened again.
    await (
      body.coopCampaign
        ? getCampaignHostRegistry().markEnded(meta.matchId)
        : store.closeMatch(meta.matchId)
    ).catch(() => undefined);
    if (sentCampaignHosted(res, e)) return;
    res.status(500).json({
      error: e instanceof Error ? e.message : 'Failed to create match',
    });
    return;
  } finally {
    release();
  }

  res.status(201).json({
    matchId: meta.matchId,
    wsUrl: matchSocketUrl(req, meta.matchId),
    roomCode: meta.roomCode,
    meta,
  });
}

export default refuseNewerMatchData(handler);
