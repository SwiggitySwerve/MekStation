import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  ISalvageAllocation,
  ISalvageCandidate,
  ISalvageReport,
} from '@/types/campaign/Salvage';

import { storedAllocation } from '../storedSalvage';
import { withoutUnreadRecords } from '../unreadSalvageRecords';

const wreck = (unitId: string, armor: number | null): ISalvageCandidate =>
  ({
    source: 'unit',
    unitId,
    recoveredValue: 5,
    ...(armor !== null && {
      recovery: { unitRef: 'locust-lct-1v', combatState: { armor } },
    }),
  }) as unknown as ISalvageCandidate;

/** One battle; each list names the armor in the record of each wreck. */
function campaignWith(lists: {
  pool: readonly (number | null)[];
  mercenary: readonly (number | null)[];
  employer?: readonly (number | null)[];
  report?: readonly (number | null)[];
}): ICampaign {
  const wrecks = (armor: readonly (number | null)[] = []) =>
    armor.map((value, index) => wreck(`enemy-${index}`, value));
  return {
    id: 'c',
    salvageAllocations: {
      m: {
        pool: { battleId: 'm', candidates: wrecks(lists.pool) },
        mercenaryAward: { candidates: wrecks(lists.mercenary) },
        employerAward: { candidates: wrecks(lists.employer) },
      } as unknown as ISalvageAllocation,
    },
    ...(lists.report && {
      salvageReports: {
        m: { matchId: 'm', candidates: wrecks(lists.report) },
      } as unknown as Record<string, ISalvageReport>,
    }),
  } as unknown as ICampaign;
}

it('takes out what an award holds too and leaves the award', () => {
  const campaign = campaignWith({ pool: [1], mercenary: [1], report: [1] });
  const before = JSON.parse(JSON.stringify(campaign)) as ICampaign;
  expect(withoutUnreadRecords(campaign)).toStrictEqual(
    campaignWith({ pool: [null], mercenary: [1], report: [null] }),
  );
  expect(campaign).toStrictEqual(before);
});

it("counts the employer's award, and adds no reports where there are none", () => {
  const campaign = campaignWith({ pool: [1], mercenary: [], employer: [1] });
  const lighter = withoutUnreadRecords(campaign);
  expect(lighter.salvageAllocations!.m.pool.candidates).toEqual([
    wreck('enemy-0', null),
  ]);
  expect('salvageReports' in lighter).toBe(false);
});

it.each([
  ['the award lacks one', { pool: [1, 2], mercenary: [1, null] }],
  ['the award holds another', { pool: [1], mercenary: [9] }],
  ['only the report has it', { pool: [], mercenary: [], report: [1] }],
  ['the award has none of two alike', { pool: [1, 1], mercenary: [1] }],
  ['there is no copy', { pool: [null], mercenary: [1], report: [null] }],
])('changes nothing when %s', (_when, lists) => {
  const campaign = campaignWith(lists);
  expect(withoutUnreadRecords(campaign)).toBe(campaign);
});

it('keeps the record of a report whose battle has no awards', () => {
  const { salvageReports } = campaignWith({
    pool: [],
    mercenary: [],
    report: [1],
  });
  const campaign = { id: 'c', salvageReports } as unknown as ICampaign;
  expect(withoutUnreadRecords(campaign)).toBe(campaign);
});

/** `lists` as a battle counted now is stored: once, with the pool's order. */
function storedOnce(lists: Parameters<typeof campaignWith>[0]) {
  return storedAllocation(campaignWith(lists).salvageAllocations!.m);
}

it.each([
  ['shared out', { pool: [1, 2], mercenary: [1, 2] }],
  ['without a contract', { pool: [1], mercenary: [] }],
])('leaves a battle stored once alone, %s', (_when, lists) => {
  const stored = storedOnce(lists);
  expect(stored.pool.order).toBeDefined();
  const alone = { id: 'c', salvageAllocations: { n: stored } };
  expect(withoutUnreadRecords(alone)).toBe(alone);

  const old = campaignWith({ pool: [1], mercenary: [1], report: [1] });
  const both = {
    ...old,
    salvageAllocations: { ...old.salvageAllocations, n: stored },
  };
  const lighter: ICampaign = withoutUnreadRecords(both);
  expect(lighter.salvageAllocations!.n).toBe(stored);
  expect(lighter).toStrictEqual({
    ...both,
    ...campaignWith({ pool: [null], mercenary: [1], report: [null] }),
    salvageAllocations: {
      ...campaignWith({ pool: [null], mercenary: [1] }).salvageAllocations,
      n: stored,
    },
  });
  expect(lighter.salvageAllocations!.m.pool).not.toHaveProperty('order');
});
