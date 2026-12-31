/** The site of a contract battle through every way a campaign is saved. */
import type { IBattleSite } from '@/types/campaign/ContractBattle';
import type { IContract, IMission } from '@/types/campaign/Mission';

import { stagedContract } from '@/lib/campaign/contracts/__tests__/contractCompletion.fixtures';
import { CombatRole } from '@/types/campaign/scenario/scenarioTypes';
import { siteProfile } from '@/utils/gameplay/battlefield/climate';
import { logger } from '@/utils/logger';

import { buildSerializedCampaign } from '../campaignEnvelope';
import { rehydrateCampaignMission } from '../missionSerialization';
import {
  deserializeCampaignBody,
  serializeCampaign,
} from '../serializeCampaign';
import { buildPopulatedCampaign } from './campaignFixture';

const SITE: IBattleSite = {
  profile: siteProfile(undefined, 4, {}, 8),
  seed: 123,
  siteNumber: 4,
  generatorVersion: 1,
};
const battle = (id: string, site?: unknown) => ({
  id,
  forceId: 'force',
  role: CombatRole.PATROL,
  enemy: 'Liao',
  scenarioType: 'standup',
  conditions: { temperature: 4 },
  strengthPercent: 100,
  offeredOn: '3025-01-03',
  dueOn: '3025-01-10',
  ...(site !== undefined && { site }),
});
const contractWith = (...battles: unknown[]) =>
  ({ ...stagedContract(), battles }) as IContract;
const battlesOf = (mission: IMission | undefined) =>
  (mission as IContract).battles;
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));

let warn: jest.SpyInstance;
beforeEach(() => {
  warn = jest.spyOn(logger, 'warn').mockImplementation(() => {});
});
afterEach(() => warn.mockRestore());

it('comes back equal, byte for byte, from a saved and an exported campaign', () => {
  const contract = contractWith(
    battle('sited', SITE),
    battle('later', { ...SITE, generatorVersion: 9 }),
    battle('plain'),
  );
  const campaign = {
    ...buildPopulatedCampaign(),
    missions: new Map<string, IMission>([[contract.id, contract]]),
  };
  const body = serializeCampaign(campaign);
  const file = buildSerializedCampaign(campaign, 'device', 0);
  for (const saved of [body, file.body]) {
    const loaded = deserializeCampaignBody(copy(saved));
    expect(battlesOf(loaded.missions.get(contract.id))).toEqual(
      contract.battles,
    );
    expect(JSON.stringify(serializeCampaign(loaded).missions)).toBe(
      JSON.stringify(saved.missions),
    );
  }
  expect(warn).not.toHaveBeenCalled();
});

it.each([
  ['null', null],
  ['a text', 'hills'],
  ['a profile of something else', { ...SITE, profile: { version: 2 } }],
])('drops %s as a site, says so and keeps the battle', (_, broken) => {
  const loaded = rehydrateCampaignMission(
    copy(contractWith(battle('broken', broken), battle('sited', SITE))),
  );
  expect(battlesOf(loaded)).toStrictEqual([
    battle('broken'),
    battle('sited', SITE),
  ]);
  expect(warn).toHaveBeenCalledTimes(1);
  expect(String(warn.mock.calls[0][0])).toContain('"broken"');
});
