/** The repair site each type of contract gives, and the rolls it weighs on. */
import type { ICampaign } from '@/types/campaign/Campaign';

import { AtBContractType } from '@/types/campaign/contracts/contractTypes';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';
import { PartQuality } from '@/types/campaign/quality/PartQuality';

import { refitTarget } from '../../refit/refitCheck';
import { maintenanceTarget } from '../maintenanceCheck';
import { repairSite } from '../repairSite';

const contract = (
  atbContractType?: AtBContractType,
  status = MissionStatus.ACTIVE,
) => ({
  ...createContract({
    id: 'contract',
    name: 'Contract',
    employerId: 'davion',
    targetId: 'kurita',
    status,
  }),
  atbContractType,
});
const campaign = (...contracts: ReturnType<typeof contract>[]) =>
  ({
    currentDate: new Date('3025-06-15T00:00:00Z'),
    options: {},
    missions: new Map(contracts.map((one, index) => [`c${index}`, one])),
  }) as unknown as ICampaign;

const { GUERRILLA_WARFARE, SABOTAGE, OBJECTIVE_RAID, GARRISON_DUTY } =
  AtBContractType;

it.each([
  ['no contract', [], 0],
  ['a contract without a type', [contract()], 0],
  ['garrison duty', [contract(GARRISON_DUTY)], 0],
  ['a raid', [contract(OBJECTIVE_RAID)], 1],
  ['guerrilla warfare', [contract(GUERRILLA_WARFARE)], 2],
  ['sabotage', [contract(SABOTAGE)], 2],
  ['the better of two', [contract(SABOTAGE), contract(OBJECTIVE_RAID)], 1],
  [
    'a guerrilla contract that is over',
    [contract(SABOTAGE, MissionStatus.SUCCESS)],
    0,
  ],
])('with %s', (_name, contracts, modifier) => {
  expect(repairSite(campaign(...contracts), 'atlas').modifier).toBe(modifier);
});

it('makes a refit and a maintenance check harder', () => {
  const [home, raid] = [campaign(), campaign(contract(OBJECTIVE_RAID))];
  const refit = (at: ICampaign) => refitTarget(at, undefined, 'atlas', 3);
  expect(refit(raid)).toBe(refit(home) + 1);

  const check = (at: ICampaign) =>
    maintenanceTarget({
      quality: PartQuality.D,
      techSkill: 7,
      unpaid: false,
      site: repairSite(at, 'atlas'),
    });
  expect(check(raid)).toBe(check(home) + 1);
});
