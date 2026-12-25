import type Database from 'better-sqlite3';

import type { IMission } from '@/types/campaign/Mission';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type { ISoloCampaignAccess } from '@/types/campaign/SoloCampaign';
import type { IGameCreatedPayload } from '@/types/gameplay';

import {
  readSoloAuthority,
  soloDatabase,
} from '@/lib/campaign/authority/soloAuthority';
import { unstartedContractRefusal } from '@/lib/campaign/contracts/contractArrival';
import {
  activeSoloBattles,
  bindSoloScenario,
  readSoloScenario,
} from '@/services/campaignPersistence/SoloBattleStore';
import { getEncounterService } from '@/services/encounter/EncounterService';
import { isContractInert } from '@/types/campaign/ContractLifecycleRules';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { isContract } from '@/types/campaign/Mission';
import {
  soloScenarioSchema,
  type SoloEncounterSelection,
} from '@/types/campaign/SoloEncounter';
import { itemAt } from '@/utils/indexed';

function activeMission(
  record: SerializedCampaign,
  missionId: string,
  scenarioId: string,
) {
  const missions = record.body.missions.filter(([id]) => id === missionId);
  const mission = missions[0]?.[1];
  if (
    missions.length !== 1 ||
    !mission ||
    mission.id !== missionId ||
    mission.status !== MissionStatus.ACTIVE ||
    !mission.scenarioIds.includes(scenarioId)
  )
    throw new Error('Scenario is not part of an active campaign mission');
  if (isContract(mission) && isContractInert(mission))
    throw new Error('This mission requires unsupported contract rules');
  const unstarted = unstartedContractRefusal(
    mission,
    new Date(record.body.currentDate),
  );
  if (unstarted) throw new Error(unstarted);
  return mission;
}

/** Bind the immutable source when the verified owner creates the encounter. */
export function createSoloScenarioEncounter(
  access: ISoloCampaignAccess,
  input: unknown,
): string {
  const db = soloDatabase();
  const { missionId, scenarioId, name } = soloScenarioSchema.parse(input);
  return db
    .transaction(() => {
      const { record } = readSoloAuthority(db, access);
      activeMission(record, missionId, scenarioId);
      const created = getEncounterService().createEncounter({ name });
      if (!created.success || !created.id)
        throw new Error(created.error ?? 'Cannot create scenario encounter');
      bindSoloScenario(db, created.id, {
        campaignId: record.campaignId,
        contractId: missionId,
        scenarioId,
      });
      return created.id;
    })
    .immediate();
}

export function readSoloMission(
  db: Database.Database,
  record: SerializedCampaign,
  selection: SoloEncounterSelection,
): { mission: IMission; contractId: string | null } {
  const { missionId, scenarioId, encounterId } = selection;
  const mission = activeMission(record, missionId, scenarioId);
  const meta = readSoloScenario(db, encounterId);
  // A whole-campaign save can put any encounter ID in scenarioIds. That
  // cannot claim a standalone encounter or one owned by another campaign.
  if (
    !meta ||
    meta.campaignId !== record.campaignId ||
    meta.scenarioId !== scenarioId ||
    meta.contractId !== missionId
  )
    throw new Error(
      'Encounter is unbound or belongs to another campaign scenario',
    );
  return { mission, contractId: isContract(mission) ? missionId : null };
}

export function assertSoloDeploymentAvailable(
  db: Database.Database,
  campaignId: string,
  scenarioId: string,
  rosterIds: ReadonlySet<string>,
  pilotIds: ReadonlySet<string>,
): void {
  for (const { events, deployment } of activeSoloBattles(db, campaignId)) {
    const { config, units } = itemAt(events, 0).payload as IGameCreatedPayload;
    if (
      config.scenarioId === scenarioId ||
      Object.values(deployment.unitManifest).some(
        (entry) => 'rosterUnitId' in entry && rosterIds.has(entry.rosterUnitId),
      ) ||
      units.some((unit) => unit.pilotRef && pilotIds.has(unit.pilotRef))
    )
      throw new Error(
        'Scenario, unit or pilot already deployed in an active battle',
      );
  }
}
