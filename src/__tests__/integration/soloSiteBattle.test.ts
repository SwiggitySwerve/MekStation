/**
 * A solo contract battle at a site, through the real routes and database: the
 * stored encounter has the map of the site, the battle opens on it, and a
 * launch repeated before the battle keeps both.
 */
import type { IEncounter } from '@/types/encounter';
import type { IForce } from '@/types/force';

import { GameEngine } from '@/engine/GameEngine';
import { galateaSite } from '@/lib/campaign/encounter/__tests__/contractSite.test-helpers';
import { materializeCampaignMissionEncounter } from '@/lib/campaign/encounter/materializeCampaignMissionEncounter';
import { rosterUnitsToForceUnits } from '@/lib/campaign/encounter/materializeCampaignMissionEncounter.forceUnits';
import {
  type IMadeMissionMap,
  type IMissionBoard,
  mapQuestion,
  missionBoard,
} from '@/lib/campaign/encounter/missionBoard';
import { storedMissionMap } from '@/lib/campaign/encounter/reusableEncounter';
import {
  createInProcessApiFetch,
  initializeInProcessApiDatabase,
} from '@/lib/campaign/fastForward/inProcessApiRouter';
import { readyCanonicalCatalog } from '@/lib/campaign/readiness/canonicalCatalogAdmission';
import { publicCatalogFetch } from '@/lib/multiplayer/server/__tests__/publicCatalogFetch.test-helpers';
import { prepareEncounterBattle } from '@/pages-modules/gameplay/encounters/prepareEncounterBattle';
import { buildGameConfigFromEncounter } from '@/services/encounter/encounterToGameSession';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';
import { CombatRole } from '@/types/campaign/scenario/scenarioTypes';
import { PilotType } from '@/types/pilot';
import {
  wetStarts,
  wetValley,
} from '@/utils/gameplay/battlefield/__tests__/wetStarts';
import {
  createEncounterGrid,
  initialSessionTerrain,
  seedHexTerrainFromGrid,
} from '@/utils/gameplay/sessionTerrain';

const browserFetch = globalThis.fetch;
beforeAll(() => {
  globalThis.fetch = publicCatalogFetch();
});
afterAll(() => {
  globalThis.fetch = browserFetch;
});

const ROSTER = (pilotId?: string) => [
  {
    unitId: 'u1',
    unitName: 'Marauder',
    chassisVariant: 'MAD-3R',
    pilotId,
    unitRef: 'marauder-mad-3r',
    readiness: 'Ready' as const,
  },
];

it('fights a contract battle on the map of its site, and only on that one', async () => {
  initializeInProcessApiDatabase();
  const api = createInProcessApiFetch();
  const read = async <T>(path: string) => (await (await api(path)).json()) as T;
  const { id: pilotId } = getPilotRepository().create({
    identity: { name: 'Ari' },
    type: PilotType.Persistent,
    skills: { gunnery: 4, piloting: 5 },
  });
  const battle = {
    id: 'scn-1',
    forceId: 'lance-1',
    role: CombatRole.PATROL,
    enemy: 'Kurita',
    scenarioType: 'probe',
    conditions: { weather: 'sandstorm' },
    strengthPercent: 100,
    offeredOn: '3025-01-03',
    dueOn: '3025-01-10',
    site: await galateaSite(),
  } as const;
  const launch = (encounterId?: string, map?: IMadeMissionMap) => {
    const opened = { ...battle, ...(encounterId && { encounterId }) };
    const contract = createContract({
      id: 'contract-1',
      name: 'Border Raid',
      employerId: 'Davion',
      targetId: 'Kurita',
      status: MissionStatus.ACTIVE,
      scenarioIds: encounterId ? [encounterId] : [],
    });
    return materializeCampaignMissionEncounter({
      campaign: {
        id: 'campaign-1',
        name: 'Gray Dawn',
        currentDate: new Date('3025-01-03T00:00:00.000Z'),
        missions: new Map([[contract.id, { ...contract, battles: [opened] }]]),
        refitOrders: [],
      },
      missionId: contract.id,
      battle: opened,
      rosterUnits: ROSTER(pilotId),
      catalog: readyCanonicalCatalog(['marauder-mad-3r']),
      fetchImpl: api,
      map,
    });
  };
  const encounterOf = async (id: string) =>
    (await read<{ encounter: IEncounter }>(`/api/encounters/${id}`)).encounter;
  const forceOf = async (id?: string) =>
    (await read<{ force: IForce }>(`/api/forces/${id}`)).force;

  const first = await launch();
  const encounter = await encounterOf(first.encounterId);
  const { board, origin } = (await missionBoard(battle, 1)) as IMissionBoard;
  expect(encounter.mapConfig).toMatchObject({
    radius: board.radius,
    board,
    origin,
  });
  // The map the player was shown is stored as it is; the name tells them apart.
  const shownBoard = { ...board, name: 'Shown Before' };
  const question = mapQuestion(battle, 1)!;
  const shown = await launch(undefined, {
    question,
    answer: { board: shownBoard, origin },
  });
  expect((await encounterOf(shown.encounterId)).mapConfig.board).toEqual(
    shownBoard,
  );

  // The page shows what the next launch opens: the map as the player left it.
  const held = (
    units = rosterUnitsToForceUnits(ROSTER(pilotId)),
    encounterId = first.encounterId,
    site = battle.site,
  ) =>
    storedMissionMap({
      campaign: { id: 'campaign-1', missions: new Map() },
      missionId: 'contract-1',
      battle: { ...battle, site, encounterId },
      units,
      fetchImpl: api,
    });
  expect(await held()).toEqual({ mapConfig: encounter.mapConfig, origin });
  expect(await held([])).toBeUndefined();
  // A map with other hexes, or of another site, is not the contract's own.
  const other = { ...battle.site, seed: battle.site.seed + 100 };
  expect(await held(undefined, undefined, other)).toEqual({
    mapConfig: encounter.mapConfig,
  });
  const edited = {
    ...encounter.mapConfig,
    board: {
      ...board,
      hexes: board.hexes.map((hex, at) =>
        at ? hex : { ...hex, elevation: 9 },
      ),
    },
  };
  await api(`/api/encounters/${shown.encounterId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mapConfig: edited }),
  });
  const kept = await held(undefined, shown.encounterId);
  expect(kept?.mapConfig.board).toEqual(edited.board);
  expect(kept?.origin).toBeUndefined();

  const again = await launch(first.encounterId);
  expect(again).toMatchObject({
    reused: true,
    encounterId: first.encounterId,
  });
  expect(await encounterOf(first.encounterId)).toEqual(encounter);

  const playerForce = await forceOf(encounter.playerForce?.forceId);
  const opponentForce = await forceOf(encounter.opponentForce?.forceId);
  const open = async (mapConfig: IEncounter['mapConfig']) => {
    const { prepared, engineConfig } = await prepareEncounterBattle({
      playerForce,
      opponentForce,
      pilots: [...getPilotRepository().list()],
      resolved: { campaignId: null, conflict: false },
      encounterId: encounter.id,
      reviewedRules: () => {
        throw new Error('no campaign is open');
      },
      gameConfig: buildGameConfigFromEncounter({ ...encounter, mapConfig }),
      mapConfig,
      fights: true,
    });
    return new GameEngine({ seed: 7, ...engineConfig })
      .createInteractiveSession(
        prepared.playerAdapted,
        prepared.opponentAdapted,
        prepared.gameUnits,
      )
      .getSession();
  };
  const session = await open(encounter.mapConfig);
  expect(initialSessionTerrain(session)).toEqual(
    seedHexTerrainFromGrid(
      createEncounterGrid({ radius: board.radius, board }),
    ),
  );

  // Nobody starts in water on a generated map; a board without its origin
  // keeps the usual start hexes.
  const wet = wetValley();
  const onWet = { ...encounter.mapConfig, ...wet, radius: wet.board.radius };
  expect(wetStarts((await open(onWet)).events)).toEqual([]);
  const loaded = await open({ ...onWet, origin: undefined });
  expect(wetStarts(loaded.events)).toHaveLength(1);
});
