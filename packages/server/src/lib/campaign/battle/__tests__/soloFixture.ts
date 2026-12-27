import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { findBattle, type IBattleSearch } from '@/__tests__/helpers/findBattle';
import {
  loadAircraftForces,
  loadRatedForces,
  loadVehicleForces,
} from '@/constants/scenario/rats/factionForces';
import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { createSoloCampaign } from '@/lib/campaign/authority/soloCampaign';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { loadStarMap } from '@/lib/starmap/starMap';
import { resetEncounterRepository } from '@/services/encounter/EncounterRepository';
import {
  getEncounterService,
  resetEncounterService,
} from '@/services/encounter/EncounterService';
import {
  getForceRepository,
  resetForceRepository,
} from '@/services/forces/ForceRepository';
import { installNodeCanonicalUnitStatsResolver } from '@/services/forces/ForceRepository.helpers.server';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  getPilotRepository,
  resetPilotRepository,
} from '@/services/pilots/PilotRepository';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';
import { createInitialCombatState } from '@/types/campaign/UnitCombatState';
import { TerrainPreset, VictoryConditionType } from '@/types/encounter';
import { ForceType } from '@/types/force';
import { PilotType } from '@/types/pilot';

import { createSoloScenarioEncounter } from '../soloScenario';

// A month start draws contract offers, which need the map.
beforeAll(() =>
  Promise.all([
    loadStarMap(),
    loadRatedForces(),
    loadVehicleForces(),
    loadAircraftForces(),
  ]),
);

let temp: string;
function close() {
  resetEncounterService();
  resetEncounterRepository();
  resetForceRepository();
  resetPilotRepository();
  resetSQLiteService();
}
export function restart() {
  close();
  getSQLiteService({ path: join(temp, 'campaign.sqlite') }).initialize();
  installNodeCanonicalUnitStatsResolver();
}
function startDatabase() {
  temp = mkdtempSync(join(tmpdir(), 'encounter-'));
  restart();
}
function disposeDatabase() {
  close();
  rmSync(temp, { recursive: true, force: true });
}
export function withSoloDatabase() {
  beforeEach(startDatabase);
  afterEach(disposeDatabase);
}

/** Freezes Date alone at the current instant; restore with useRealTimers. */
export function sameInstant() {
  jest.useFakeTimers({
    now: Date.now(),
    doNotFake: [
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'requestIdleCallback',
      'cancelIdleCallback',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
      'setTimeout',
      'clearTimeout',
    ],
  });
}

/** Run sequential cases with independent files and the same campaign ID. */
export async function inSoloDatabase<T>(run: () => Promise<T>): Promise<T> {
  startDatabase();
  try {
    return await run();
  } finally {
    disposeDatabase();
  }
}

/** Search campaign seeds. Every try after the first gets an empty database. */
export function findSoloBattle<T>(search: IBattleSearch<T>): Promise<T> {
  return findBattle({
    ...search,
    play: (seed) => {
      if (seed !== search.firstSeed) {
        disposeDatabase();
        startDatabase();
      }
      return search.play(seed);
    },
  });
}

export const defaults = {
  baseId: 'mekstation',
  baseVersion: 1,
  overrides: {},
} as const;
export const nondefault = {
  ...defaults,
  overrides: { rangedPenaltyPerWound: 0 },
} as const;
const unitId = 'company-roster-9';
const forceId = 'command-lance';
const missionId = 'contract-42';
const scenarioId = 'scenario-A';
export const flags = ['terrain:clear', 'tacops_los1'];
export function requireId(result: {
  success: boolean;
  id?: string;
  error?: string;
}) {
  if (!result.success || !result.id)
    throw new Error(result.error ?? 'missing id');
  return result.id;
}
export function createSoloPilot(name: string, gunnery: number) {
  return requireId(
    getPilotRepository().create({
      identity: { name },
      type: PilotType.Persistent,
      skills: { gunnery, piloting: 4 },
    }),
  );
}
function force(
  name: string,
  pilotId: string,
  design: string,
  campaignId?: string,
) {
  const repository = getForceRepository();
  const id = requireId(
    repository.createForce({ name, forceType: ForceType.Lance }),
  );
  const assignment = repository.getForceById(id)!.assignments[0];
  const update = repository.updateAssignment(assignment.id, {
    pilotId,
    unitId: design,
    ...(campaignId && { campaignId, rosterUnitId: unitId }),
  });
  if (!update.success) throw new Error(update.error);
  return id;
}

export function setupSolo(
  mode: 'snapshot' | 'journal',
  campaignId = 'campaign-17',
  unitRef = 'awesome-aws-8q',
  ammoPerBin: Record<string, number> | 'unfought' = {},
  rngSeed = 2197,
) {
  const base = buildPopulatedCampaign();
  const pilotId = createSoloPilot('Evelyn', 2);
  const opponentId = createSoloPilot('Derek', 4);
  const commander = {
    ...[...base.forces.values()][0],
    id: forceId,
    unitIds: [unitId],
  };
  const mission = createContract({
    id: missionId,
    name: 'Scouting',
    employerId: 'house',
    targetId: 'pirates',
    scenarioIds: [scenarioId, 'scenario-B'],
    status: MissionStatus.ACTIVE,
  });
  const definition = getNodeCanonicalUnitService().getByIdSync(unitRef, {
    strict: true,
  })!;
  const design = adaptUnitFromData(definition);
  const condition =
    ammoPerBin === 'unfought'
      ? undefined
      : createInitialCombatState({
          unitId,
          armorPerLocation: { ...design.armor, head: 5 },
          structurePerLocation: design.structure,
          ammoPerBin,
        });
  const envelope = buildSerializedCampaign(
    {
      ...base,
      id: campaignId,
      forces: new Map([[forceId, commander]]),
      rootForceId: forceId,
      missions: new Map([[missionId, mission]]),
      unitCombatStates: condition ? { [unitId]: condition } : {},
    },
    'local-device',
    0,
    {
      campaignId,
      units: [
        {
          unitId,
          unitRef,
          pilotId,
          unitSource: 'canonical',
          unitName: definition.chassis,
          chassisVariant: definition.variant,
          readiness: condition ? 'Damaged' : 'Ready',
        },
      ],
      pilots: [
        {
          pilotId,
          pilotName: 'Evelyn',
          status: CampaignPilotStatus.Active,
          wounds: 2,
          recoveryTime: 0,
          xp: 0,
          campaignXpEarned: 0,
          campaignKills: 0,
          campaignMissions: 0,
          primaryRole: CampaignPersonnelRole.PILOT,
          rankIndex: 0,
          hireDate: '3025-01-01',
          assignedUnitId: unitId,
          unitRef,
        },
      ],
      missions: [],
      activeMissionId: null,
      missionCount: 0,
    },
  );
  const access = createSoloCampaign(
    { ...envelope, body: { ...envelope.body, rngSeed } },
    mode,
    nondefault,
  );
  const playerForceId = force('Command', pilotId, unitRef, campaignId);
  const opponentForceId = force('Raiders', opponentId, 'locust-lct-1v');
  function newEncounter(scenario = scenarioId) {
    const service = getEncounterService();
    const encounterId = createSoloScenarioEncounter(access, {
      missionId,
      scenarioId: scenario,
      name: 'Intercept',
    });
    const update = service.updateEncounter(encounterId, {
      playerForceId,
      opponentForceId,
      optionalRules: flags,
      mapConfig: {
        radius: 9,
        terrain: TerrainPreset.Clear,
        playerDeploymentZone: 'south',
        opponentDeploymentZone: 'north',
      },
      victoryConditions: [
        { type: VictoryConditionType.DestroyAll },
        { type: VictoryConditionType.TurnLimit, turnLimit: 20 },
      ],
    });
    if (!update.success) throw new Error(update.error);
    return { forceId, missionId, scenarioId: scenario, encounterId };
  }
  return {
    access,
    pilotId,
    opponentId,
    unitId,
    unitRef,
    playerForceId,
    opponentForceId,
    newEncounter,
    selection: newEncounter(),
  };
}
