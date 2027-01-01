/**
 * A fast-forwarded contract battle whose offer names a site is fought on the
 * map of that site; when no map can be made the runner says so and fights on
 * open ground.
 */
import type { ICampaignWithBridgeState } from '@/lib/campaign/processors/scenarioEncounterBridgeProcessor';
import type { IContractBattle } from '@/types/campaign/ContractBattle';

import { adaptUnit } from '@/engine/adapters/CompendiumAdapter';
import { galateaSite } from '@/lib/campaign/encounter/__tests__/contractSite.test-helpers';
import { generatedBoard } from '@/lib/campaign/encounter/generatedBoard';
import {
  type IMissionBoard,
  missionBoard,
} from '@/lib/campaign/encounter/missionBoard';
import { establishFastForwardCampaign } from '@/lib/campaign/fastForward/fastForwardBattleRules';
import { runFastForwardBattle } from '@/lib/campaign/fastForward/fastForwardCombatRunner';
import { buildFastForwardFixture } from '@/lib/campaign/fastForward/fastForwardFixture';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { isContract } from '@/types/campaign/Mission';
import { GameSide } from '@/types/gameplay';
import {
  wetStarts,
  wetValley,
} from '@/utils/gameplay/battlefield/__tests__/wetStarts';
import {
  createEncounterGrid,
  initialSessionTerrain,
  seedHexTerrainFromGrid,
} from '@/utils/gameplay/sessionTerrain';
import { logger } from '@/utils/logger';

import { liveCampaignStores } from './fastForwardCampaignStores';
import { primeWorld, resetWorld } from './fastForwardTestSupport';

jest.mock('@/engine/adapters/CompendiumAdapter', () => ({
  adaptUnit: jest.fn(),
}));

// The real generator, which one test makes fail.
jest.mock('@/lib/campaign/encounter/generatedBoard', () => {
  const real = jest.requireActual<
    typeof import('@/lib/campaign/encounter/generatedBoard')
  >('@/lib/campaign/encounter/generatedBoard');
  return { ...real, generatedBoard: jest.fn(real.generatedBoard) };
});

beforeEach(() => {
  primeWorld(adaptUnit as jest.MockedFunction<typeof adaptUnit>);
  usePilotStore.setState({ vaultLoaded: true });
});

afterEach(() => {
  jest.restoreAllMocks();
  resetWorld();
});

/**
 * Fights the fixture's first battle, offered at a site on Galatea as a convoy
 * in a sandstorm with an ally, and followed by a battle on another map.
 */
async function fightAtSite() {
  const { campaign } = buildFastForwardFixture({ useRoleBasedSalaries: false });
  establishFastForwardCampaign(campaign);
  const store = useCampaignStore();
  store.getState().switchCampaign(campaign);
  const day = await store.getState().advanceDay();
  const after = day!.campaign as ICampaignWithBridgeState;
  const scenarioId = after.bridgedScenarioIds![0];
  const bridged = after.bridgedEncounters![scenarioId];
  const { contractId } = bridged.campaignMeta!;
  const contract = after.missions.get(contractId)!;
  if (!isContract(contract)) throw new Error('the mission is no contract');
  const plain = contract.battles!.find(({ id }) => id === scenarioId)!;
  const site = await galateaSite();
  const battle: IContractBattle = {
    ...plain,
    site,
    scenarioType: 'convoy_interdiction',
    conditions: { ...plain.conditions, weather: 'sandstorm' },
    allies: [{ unitRef: 'griffin-grf-1n', name: 'Griffin GRF-1N' }],
  };
  const later = { ...battle, id: 'later', site: { ...site, seed: 1 } };
  const offered = { ...contract, battles: [battle, later] };
  store.getState().updateCampaign({
    missions: new Map(after.missions).set(contractId, offered),
  });

  const detail = await runFastForwardBattle(
    { scenarioId, contractId, encounterId: bridged.id },
    { stores: liveCampaignStores },
  );
  const { session } = detail!;
  const sent = session.units.filter(({ side }) => side === GameSide.Player);
  return { session, plain: { ...plain, site }, sent: sent.length };
}

it('opens on the hexes of its own site and takes nothing else of the offer', async () => {
  const { session, plain, sent } = await fightAtSite();

  const { board } = (await missionBoard(plain, sent)) as IMissionBoard;
  expect(session.config.environmentalConditions).toBeUndefined();
  expect(session.config.mapRadius).toBe(board.radius);
  expect(initialSessionTerrain(session)).toEqual(
    seedHexTerrainFromGrid(
      createEncounterGrid({ radius: board.radius, board }),
    ),
  );
});

it('says that no map could be made and fights on open ground', async () => {
  jest.mocked(generatedBoard).mockReturnValueOnce(undefined);
  const warn = jest.spyOn(logger, 'warn');

  const { session } = await fightAtSite();

  expect(warn).toHaveBeenCalledWith(
    expect.stringContaining(
      'No map of this site could be made. The battle is on Clear ground instead.',
    ),
  );
  // Open ground as for a battle without a site: no hexes are recorded.
  expect(session.config.mapRadius).toBe(7);
  expect(initialSessionTerrain(session)).toBeUndefined();
});

it('starts nobody in water on a generated map, and as ever on a board without its origin', async () => {
  const wet = wetValley();
  jest.mocked(generatedBoard).mockReturnValueOnce(wet);
  const made = await fightAtSite();
  expect(made.session.config.mapRadius).toBe(wet.board.radius);
  expect(wetStarts(made.session.events)).toEqual([]);

  resetWorld();
  primeWorld(adaptUnit as jest.MockedFunction<typeof adaptUnit>);
  usePilotStore.setState({ vaultLoaded: true });
  const unlabelled = { ...wet.origin, hexesHash: '00000000' };
  jest.mocked(generatedBoard).mockReturnValueOnce({
    ...wet,
    origin: unlabelled,
  });
  const loaded = await fightAtSite();
  expect(wetStarts(loaded.session.events)).not.toEqual([]);
});
