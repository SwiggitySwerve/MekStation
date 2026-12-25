import { createHash } from 'node:crypto';

import type {
  CreateCoopMissionMatchBody,
  CreateMultiplayerMatchBody,
} from '@/lib/api/securitySchemas';
import type {
  IMatchMeta,
  IMatchStore,
} from '@/lib/multiplayer/server/IMatchStore';
import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

import { samePinnedCustomVersions } from '@/lib/multiplayer/server/coopMissionCustomRevision';
import { isMatchNotFound } from '@/lib/multiplayer/server/IMatchStore';
import { loadStarMap } from '@/lib/starmap/starMap';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { UnsupportedBattleUnitError } from '@/types/unit/CombatUnitFamily';
import { hashState } from '@/utils/events/hashUtils';

import type { IMatchHostBootstrap } from './ServerMatchHostBootstrap';

import { getCampaignHostRegistry } from './CampaignHostRegistry';
import {
  admitCoopMission,
  coopBattlesFought,
  CoopMissionRefusal,
  coopUnitIdentity,
  requireCoopMissionMember,
  validatePersistedCoopRoster,
} from './coopMissionAdmission';
import { sameCoopBoundDesigns } from './coopMissionAssignedDesign';
import { readCurrentCoopMission } from './coopMissionOutcome';
import { hidesInformation } from './fogMatchAdmission';
import { getDefaultMatchStore } from './getDefaultMatchStore';
import { getMatchHostRegistry } from './MatchHostRegistry';
import {
  buildMatchHostBootstrapFromMeta,
  MatchUnitReferenceError,
} from './matchUnitBootstrap';
import { namesOfPlayers } from './playerNames';
import { buildHostSession } from './ServerMatchHostBootstrap';

export function isCoopMissionBody(
  body: CreateMultiplayerMatchBody | CreateCoopMissionMatchBody,
): body is CreateCoopMissionMatchBody {
  return body.coopCampaign !== undefined && 'missionId' in body.coopCampaign;
}

async function readMission(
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

/** Writes one proposal after its last async step; resolves the stored meta. */
type CoopMissionWrite = (
  store: IMatchStore,
  proposed: IMatchMeta,
  opening: readonly IGameEvent[],
  readmit: () => void,
) => Promise<IMatchMeta>;

async function storedOrThrow(
  store: IMatchStore,
  matchId: string,
  error: unknown,
): Promise<IMatchMeta> {
  const meta = await readMission(store, matchId);
  if (!meta) throw error;
  return meta;
}

/** The mission create's one write: async create, commit before yielding. */
const createDirect: CoopMissionWrite = async (
  store,
  proposed,
  opening,
  readmit,
) => {
  let written: Promise<string> | undefined;
  // Both supported stores commit before yielding. Hold the campaign write
  // guard over the final read and that synchronous commit.
  getSQLiteService()
    .getDatabase()
    .transaction(() => {
      readmit();
      written = store.createMatch(proposed, opening);
    })
    .immediate();
  try {
    await written;
    return proposed;
  } catch (error) {
    return storedOrThrow(store, proposed.matchId, error);
  }
};

/** The route's create of a co-op mission match. */
export function createCoopMissionMatch(
  body: CreateCoopMissionMatchBody,
  actorId: string,
): Promise<IMatchMeta> {
  return runCoopMissionCreate(body, actorId, createDirect);
}

async function runCoopMissionCreate(
  body: CreateCoopMissionMatchBody,
  actorId: string,
  write: CoopMissionWrite,
): Promise<IMatchMeta> {
  getSQLiteService().initialize();
  const mission = body.coopCampaign;
  requireCoopMissionMember(mission, actorId);
  const entry = await getCampaignHostRegistry().getOrCreate(mission.sessionId);
  if (
    !entry ||
    entry.campaignId !== mission.campaignId ||
    entry.host.isClosed()
  ) {
    throw new CoopMissionRefusal(400, 'COOP_MISSION_INVALID_SESSION');
  }
  if (actorId !== entry.hostPlayerId) {
    throw new CoopMissionRefusal(403, 'COOP_MISSION_HOST_REQUIRED');
  }
  // Its units keep their campaign ids, which could name what is hidden.
  if (hidesInformation(body.config)) {
    throw new CoopMissionRefusal(400, 'COOP_MISSION_FOG_UNSUPPORTED');
  }
  // Admission draws the enemy from the tables that come with the map.
  await loadStarMap();
  const store = getDefaultMatchStore();
  const config = { ...body.config, fogOfWar: body.config.fogOfWar ?? false };
  const created = await entry.host.runBatchExclusive(async () => {
    requireCoopMissionMember(mission, actorId);
    const fingerprintFor = (
      units: NonNullable<IMatchMeta['unitBootstrap']>,
      houseRules: IMatchMeta['config']['houseRules'],
    ) =>
      createHash('sha256')
        .update(
          JSON.stringify({
            mission,
            config,
            units: units.map(coopUnitIdentity),
            ...(houseRules ? { houseRules } : {}),
          }),
        )
        .digest('hex');
    const current = await readCurrentCoopMission(store, {
      ...mission,
      battlesFought: coopBattlesFought(mission),
    });
    const { matchId } = current;
    let meta = current.match;
    if (!meta) {
      const admitted = admitCoopMission(body, entry, actorId);
      const fingerprint = fingerprintFor(
        admitted.unitBootstrap,
        admitted.houseRules,
      );
      const names = await namesOfPlayers(admitted.playerIds);
      const now = new Date().toISOString();
      const proposed: IMatchMeta = {
        matchId,
        hostPlayerId: entry.hostPlayerId,
        playerIds: Array.from(
          new Set([entry.hostPlayerId, ...admitted.playerIds]),
        ),
        sideAssignments: admitted.playerIds.map((playerId) => ({
          playerId,
          side: 'player',
        })),
        status: 'active',
        createdAt: now,
        updatedAt: now,
        config: { ...config, houseRules: admitted.houseRules },
        unitBootstrap: admitted.unitBootstrap,
        coopMission: {
          campaignId: mission.campaignId,
          sessionId: mission.sessionId,
          missionId: mission.missionId,
          acceptedHead: mission.expectedHead,
          requestFingerprint: fingerprint,
          deployingPlayerIds: Object.freeze(
            Array.from(
              new Set(
                admitted.unitBootstrap.flatMap((unit) =>
                  unit.side === 'player' && unit.ownerPlayerId !== undefined
                    ? [unit.ownerPlayerId]
                    : [],
                ),
              ),
            ).sort(),
          ),
          playerNames: Object.fromEntries(names),
          ...(admitted.assignedCatalogUnits === undefined
            ? {}
            : { assignedCatalogUnits: admitted.assignedCatalogUnits }),
        },
      };
      let bootstrap: IMatchHostBootstrap;
      try {
        bootstrap = await buildMatchHostBootstrapFromMeta(proposed, {
          pinnedCustomVersions: admitted.pinnedCustomVersions,
          assignedDesigns: admitted.assignedDesigns,
          unitRecords: admitted.unitRecords,
        });
      } catch (error) {
        if (error instanceof MatchUnitReferenceError) {
          throw new CoopMissionRefusal(400, 'COOP_MISSION_INVALID_UNIT_REF');
        }
        if (error instanceof UnsupportedBattleUnitError) {
          throw new CoopMissionRefusal(
            400,
            'COOP_MISSION_UNSUPPORTED_UNIT',
            error.message,
          );
        }
        throw error;
      }
      const { session } = buildHostSession(bootstrap);
      const opening = session.getSession().events;
      // Re-admit after catalog IO, rechecking each copy's digest and record;
      // each write commits synchronously after it.
      meta = await write(store, proposed, opening, () => {
        const readmitted = admitCoopMission(body, entry, actorId);
        if (
          fingerprintFor(readmitted.unitBootstrap, readmitted.houseRules) !==
            fingerprint ||
          !samePinnedCustomVersions(
            readmitted.pinnedCustomVersions,
            admitted.pinnedCustomVersions,
          ) ||
          !sameCoopBoundDesigns(
            readmitted.assignedDesigns,
            admitted.assignedDesigns,
          ) ||
          hashState([...readmitted.unitRecords]) !==
            hashState([...admitted.unitRecords])
        ) {
          throw new CoopMissionRefusal(409, 'COOP_MISSION_STALE_HEAD');
        }
      });
      if (meta === proposed)
        await store.seedJournalFromInitialEvents?.(matchId, opening);
    }
    const roster = meta.unitBootstrap ?? [];
    validatePersistedCoopRoster(body, roster);
    if (
      meta.coopMission?.requestFingerprint !==
      fingerprintFor(roster, meta.config.houseRules)
    ) {
      throw new CoopMissionRefusal(409, 'COOP_MISSION_IDENTITY_CONFLICT');
    }
    if (
      meta.status === 'active' &&
      !(await getMatchHostRegistry().getOrCreate(matchId))
    ) {
      throw new CoopMissionRefusal(409, 'COOP_MISSION_RECOVERY_REFUSED');
    }
    requireCoopMissionMember(mission, actorId);
    return meta;
  });
  // A retry reaches this door from the stored match even if the first append failed.
  try {
    await entry.host.announceMissionLaunched(created);
  } catch (error) {
    // Like readMission, this boundary also receives the socket graph's errors.
    if (
      error instanceof Error &&
      error.name === 'CampaignMissionLaunchRefusal'
    ) {
      throw new CoopMissionRefusal(409, error.message);
    }
    throw error;
  }
  return created;
}
