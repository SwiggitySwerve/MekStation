import { createHash } from 'node:crypto';

import type {
  CreateCoopMissionMatchBody,
  CreateMultiplayerMatchBody,
} from '@/lib/api/securitySchemas';
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import {
  loadRatedForces,
  loadVehicleForces,
  loadAircraftForces,
} from '@/constants/scenario/rats/factionForces';
import { samePinnedCustomVersions } from '@/lib/multiplayer/server/coopMissionCustomRevision';
import { findMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import { loadStarMap } from '@/lib/starmap/starMap';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { UnsupportedBattleUnitError } from '@/types/unit/CombatUnitFamily';
import { hashState } from '@/utils/events/hashUtils';

import type { ICampaignHostRegistryEntry } from './CampaignHostRegistry';
import type { IMatchHostBootstrap } from './ServerMatchHostBootstrap';

import { getCampaignHostRegistry } from './CampaignHostRegistry';
import { openMatchOfBattle, settleMatchesOfBattle } from './coopBattleMatches';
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
import { readCoopArrivalSpeeds } from './coopReinforcements';
import { getDefaultMatchStore } from './getDefaultMatchStore';
import { getMatchHostRegistry } from './MatchHostRegistry';
import { newMatchMeta } from './matchRoomCodes';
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

/**
 * The live session of a mission its host launches, with the tables the enemy
 * is drawn from loaded. Refuses everybody else.
 */
export async function openCoopMissionSession(
  mission: CreateCoopMissionMatchBody['coopCampaign'],
  actorId: string,
): Promise<ICampaignHostRegistryEntry> {
  getSQLiteService().initialize();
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
  // Admission draws the enemy from the tables that come with the map, or from
  // those of its rating, its vehicles and its aircraft.
  await Promise.all([
    loadStarMap(),
    loadRatedForces(),
    loadVehicleForces(),
    loadAircraftForces(),
  ]);
  return entry;
}

/**
 * The route's create of a co-op mission match. A battle gets one match at a
 * time: until that one is counted or closed without a result, the request that
 * made it gets it back and any other is refused.
 */
export async function createCoopMissionMatch(
  body: CreateCoopMissionMatchBody,
  actorId: string,
): Promise<IMatchMeta> {
  // Not part of `mission`: a battle launched without the word is the same one.
  const { onGeneratedMap, ...mission } = body.coopCampaign;
  const entry = await openCoopMissionSession(mission, actorId);
  const store = getDefaultMatchStore();
  const config = { ...body.config, fogOfWar: body.config.fogOfWar ?? false };
  // Settling takes the lock that the launch holds below.
  await settleMatchesOfBattle(store, body);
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
      ...coopBattlesFought(mission),
    });
    const { matchId } = current;
    let meta = current.match;
    // The next id can be free, or belong to another battle of the contract.
    if (!meta || meta.config.scenarioId !== config.scenarioId) {
      const open = await openMatchOfBattle(store, body);
      if (
        open &&
        open.coopMission?.requestFingerprint !==
          fingerprintFor(open.unitBootstrap ?? [], open.config.houseRules)
      )
        throw new CoopMissionRefusal(
          409,
          open.status === 'completed'
            ? 'COOP_MISSION_BATTLE_DECIDED'
            : 'COOP_MISSION_BATTLE_RUNNING',
        );
      meta = open ?? meta;
    }
    if (!meta) {
      const speeds = await readCoopArrivalSpeeds(body);
      const admitted = admitCoopMission(body, entry, actorId, speeds);
      const fingerprint = fingerprintFor(
        admitted.unitBootstrap,
        admitted.houseRules,
      );
      const names = await namesOfPlayers(admitted.playerIds);
      const crews = Array.from(admitted.unitRecords).flatMap(
        ([unitId, { crewIds }]) => (crewIds ? [[unitId, crewIds]] : []),
      );
      const now = new Date().toISOString();
      const proposed = newMatchMeta({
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
          ...(crews.length > 0 && { crewIds: Object.fromEntries(crews) }),
        },
      });
      let bootstrap: IMatchHostBootstrap;
      try {
        bootstrap = await buildMatchHostBootstrapFromMeta(proposed, {
          pinnedCustomVersions: admitted.pinnedCustomVersions,
          assignedDesigns: admitted.assignedDesigns,
          unitRecords: admitted.unitRecords,
          preferOpenStarts: onGeneratedMap,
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
      let written: Promise<string> | undefined;
      // Both supported stores commit before yielding. Hold the campaign write
      // guard over the final read and that synchronous commit.
      getSQLiteService()
        .getDatabase()
        .transaction(() => {
          // Re-admit after catalog IO, rechecking each copy's digest and record.
          const readmitted = admitCoopMission(body, entry, actorId, speeds);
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
          written = store.createMatch(proposed, opening);
        })
        .immediate();
      try {
        await written;
        meta = proposed;
      } catch (error) {
        const stored = await findMatchMeta(store, matchId);
        if (!stored) throw error;
        meta = stored;
      }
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
    // A battle the server is settling is launched already. Nobody opens it.
    if (
      meta.status === 'active' &&
      !(await getMatchHostRegistry()
        .getOrCreate(meta.matchId)
        .catch(() => null)) &&
      !getMatchHostRegistry().isSettling(meta.matchId)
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
    // Like findMatchMeta, this boundary also receives the socket graph's errors.
    if (
      error instanceof Error &&
      error.name === 'CampaignMissionLaunchRefusal'
    ) {
      throw new CoopMissionRefusal(409, error.message);
    }
    throw error;
  }
  // The mission's next battle has its own ground and arrivals.
  entry.setHostChoices(mission.missionId, {});
  return created;
}
