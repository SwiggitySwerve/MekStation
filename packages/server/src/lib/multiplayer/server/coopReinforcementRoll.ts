/**
 * The reinforcement rolls of a co-op battle. The server rolls once, before any
 * match is made, and saves the results on the battle, under the lock that
 * launches and results take too.
 */
import type { CreateCoopMissionMatchBody } from '@/lib/api/securitySchemas';
import type { IReinforcementTerms } from '@/lib/campaign/encounter/missionArrivals';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { SerializedCampaignBody } from '@/types/campaign/SerializedCampaign';

import {
  keepReinforcements,
  openBattles,
} from '@/lib/campaign/contracts/contractBattles';
import { withInterceptions } from '@/lib/campaign/contracts/interception';
import {
  forcesToRoll,
  withReinforcementRolls,
} from '@/lib/campaign/encounter/missionArrivals';
import { evasionFatigue } from '@/lib/campaign/fatigue/evasionFatigue';
import { serializeRosterEntry } from '@/lib/campaign/persistence/rosterEntry';
import { deserializeCampaignBody } from '@/lib/campaign/persistence/serializeCampaign';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';

import { openMatchOfBattle } from './coopBattleMatches';
import { saveCoopRecord, writableCoopRecord } from './coopCampaignRecord';
import {
  admitCoopMission,
  coopBattlesFought,
  CoopMissionRefusal,
} from './coopMissionAdmission';
import { openCoopMissionSession } from './coopMissionCreate';
import { readCurrentCoopMission } from './coopMissionOutcome';
import {
  coopCommandRoster,
  coopReinforcementTerms,
} from './coopReinforcements';
import { getDefaultMatchStore } from './getDefaultMatchStore';

/** What this launch still has to roll for, or undefined when nothing. */
function openRolls({
  config,
  coopCampaign: mission,
}: CreateCoopMissionMatchBody) {
  const stored = readCampaign(mission.campaignId);
  if (stored.kind !== 'ok') return undefined;
  const saved = stored.record.body;
  const battle = openBattles(
    saved.missions.find(([id]) => id === mission.missionId)?.[1],
  ).find(({ id }) => id === config.scenarioId);
  const terms = coopReinforcementTerms(
    saved,
    mission.missionId,
    battle,
    mission.forcesArriveLater === true,
  );
  if (!battle || !terms) return undefined;
  const sent = mission.contributions
    .filter(({ choice }) => choice === 'deploy')
    .flatMap(({ unitIds }) => unitIds);
  const forces = forcesToRoll(terms, sent);
  return forces.length > 0 ? { battle, terms, sent, forces } : undefined;
}

/**
 * Rolls for each force this launch sends from elsewhere that has no result yet,
 * and saves the results. Returns those forces; with none, the launch goes on.
 * A launch that would be refused rolls nothing, and neither does one whose
 * battle has already started.
 */
export async function rollCoopReinforcements(
  body: CreateCoopMissionMatchBody,
  actorId: string,
): Promise<readonly string[]> {
  const mission = body.coopCampaign;
  const entry = await openCoopMissionSession(mission, actorId);
  if (!openRolls(body)) return [];
  return entry.host.adoptSavedCheckpoint(
    async () => {
      // Read again under the lock: another request may have rolled.
      const open = openRolls(body);
      if (!open) return [];
      const store = getDefaultMatchStore();
      const { match } = await readCurrentCoopMission(store, {
        ...mission,
        ...coopBattlesFought(mission),
      });
      if (match || (await openMatchOfBattle(store, body))) return [];
      admitCoopMission(body, entry, actorId);
      const record = writableCoopRecord(mission.campaignId);
      if (!record)
        throw new CoopMissionRefusal(409, 'COOP_MISSION_ROLLS_NOT_KEPT');
      const { battle, terms, sent, forces } = open;
      await saveCoopRecord(
        record,
        withCoopRolls(record.body, mission.missionId, battle, terms, sent),
        new Date().toISOString(),
      );
      return forces;
    },
    undefined,
    (forces) => forces.length > 0,
  );
}

/**
 * The record after the forces among `sent` that have no result yet have rolled:
 * the results on the battle, a battle for each force that was caught, and the
 * fatigue of one that got away.
 */
function withCoopRolls(
  body: SerializedCampaignBody,
  missionId: string,
  battle: IContractBattle,
  terms: IReinforcementTerms,
  sent: readonly string[],
): SerializedCampaignBody {
  const forces = forcesToRoll(terms, sent);
  const campaign = deserializeCampaignBody(body);
  const rolled = withReinforcementRolls(battle, terms, sent);
  const { rosterProjection } = body;
  const roster = coopCommandRoster(body);
  const tired: ReadonlyMap<
    string,
    Partial<ICampaignRosterEntry>
  > = evasionFatigue(
    campaign,
    forces.filter((force) => rolled.reinforcements?.[force]?.evaded),
    roster,
  );
  return {
    ...body,
    missions: body.missions.map(([id, mission]) => [
      id,
      id === missionId
        ? withInterceptions(
            keepReinforcements(mission, rolled),
            rolled,
            campaign,
          )
        : mission,
    ]),
    ...(rosterProjection && {
      rosterProjection: {
        ...rosterProjection,
        pilots: roster.pilots.map((pilot) =>
          serializeRosterEntry({ ...pilot, ...tired.get(pilot.pilotId) }),
        ),
      },
    }),
  };
}
