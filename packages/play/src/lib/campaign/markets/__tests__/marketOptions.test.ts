/**
 * The unit market's options: units of different quality, the line about new
 * units, and standing changing how many units an employer offers.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';

import { loadFactionForces } from '@/constants/scenario/rats/factionForces';
import { convertToLegacyDayReport } from '@/lib/campaign/dayAdvancement';
import { createUnitMarketProcessor } from '@/lib/campaign/processors/marketProcessors';
import { createKeyedRandom } from '@/lib/campaign/utils/campaignRng';
import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CampaignType } from '@/types/campaign/CampaignType';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { FactionStandingLevel } from '@/types/campaign/factionStanding/IFactionStanding';
import { UnitMarketType } from '@/types/campaign/markets/marketTypes';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';

import { generateUnitOffers } from '../unitMarket';

const NEW_OPTIONS = [
  'randomUnitQuality',
  'reportMarketRestock',
  'standingChangesUnitMarket',
  'standingChangesHousing',
] as const;

beforeAll(loadFactionForces);

/** A save from before the options, with `set` on top. */
function company(set: Partial<ICampaignOptions> = {}, regard = 0): ICampaign {
  const options: Record<string, unknown> = {
    ...createDefaultCampaignOptions(),
    unitMarketMethod: 'atb_monthly',
    trackFactionStanding: true,
  };
  for (const key of NEW_OPTIONS) delete options[key];
  const contract = createContract({
    id: 'contract-1',
    name: 'Raid',
    employerId: 'davion',
    targetId: 'liao',
    status: MissionStatus.ACTIVE,
    endDate: '3025-12-31',
  });
  return {
    id: 'campaign-001',
    name: 'Test',
    currentDate: new Date('3025-06-01T00:00:00Z'),
    factionId: 'mercenary',
    forces: new Map(),
    rootForceId: 'root',
    missions: new Map([[contract.id, contract]]),
    finances: { transactions: [], balance: new Money(0) },
    factionStandings: {
      davion: {
        factionId: 'davion',
        regard,
        level: FactionStandingLevel.LEVEL_4,
        accoladeLevel: 0,
        censureLevel: 0,
        history: [],
      },
    },
    options: { ...(options as unknown as ICampaignOptions), ...set },
    campaignType: CampaignType.MERCENARY,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
    unitCombatStates: {},
  };
}

/** The offers of the same month on many days, each from a seeded stream. */
const offers = (campaign: ICampaign) =>
  Array.from({ length: 28 }, (_, day) => {
    const currentDate = new Date(Date.UTC(3025, 5, day + 1));
    return generateUnitOffers(
      { ...campaign, currentDate },
      createKeyedRandom(campaign, `day-${day}`),
    );
  }).flat();

const grades = (campaign: ICampaign, market: UnitMarketType) =>
  new Set(
    offers(campaign)
      .filter(({ marketType }) => marketType === market)
      .map(({ quality }) => quality),
  );

const employerCount = (campaign: ICampaign) =>
  offers(campaign).filter(
    ({ marketType }) => marketType === UnitMarketType.EMPLOYER,
  ).length;

const withoutQuality = (campaign: ICampaign) =>
  offers(campaign).map(({ quality: _quality, ...rest }) => rest);

describe('units of different quality', () => {
  it('keeps each market its one grade in a save without the option', () => {
    expect(grades(company(), UnitMarketType.OPEN)).toEqual(new Set(['C']));
    expect(grades(company(), UnitMarketType.MERCENARY)).toEqual(new Set(['C']));
    expect(grades(company(), UnitMarketType.EMPLOYER)).toEqual(new Set(['B']));
  });

  it("keeps each market's own grade when turned off", () => {
    const off = company({ randomUnitQuality: false });
    expect(offers(off)).toEqual(offers(company()));
  });

  it('rolls the grade when turned on, and changes nothing else', () => {
    const on = company({ randomUnitQuality: true });
    expect(grades(on, UnitMarketType.OPEN)).toEqual(
      new Set(['A', 'B', 'C', 'D', 'E', 'F']),
    );
    // 2d6 - 1 never reaches the 12 an F needs.
    expect(grades(on, UnitMarketType.EMPLOYER).has('F')).toBe(false);
    expect(grades(on, UnitMarketType.EMPLOYER).size).toBeGreaterThan(3);
    expect(grades(on, UnitMarketType.BLACK_MARKET)).toEqual(
      grades(company(), UnitMarketType.BLACK_MARKET),
    );
    expect(withoutQuality(on)).toEqual(withoutQuality(company()));
  });
});

describe('standing changes the unit market', () => {
  it('offers more for a liked company and fewer for a disliked one', () => {
    const on = { standingChangesUnitMarket: true };
    const usual = employerCount(company());
    expect(employerCount(company(on, 0))).toBe(usual);
    expect(employerCount(company(on, 55))).toBeGreaterThan(usual);
    expect(employerCount(company(on, -55))).toBeLessThan(usual);
  });

  it('changes nothing without the option or without tracked standing', () => {
    expect(offers(company({}, 55))).toEqual(offers(company({}, 0)));
    const untracked = {
      standingChangesUnitMarket: true,
      trackFactionStanding: false,
    };
    expect(employerCount(company(untracked, 55))).toBe(
      employerCount(company()),
    );
  });
});

describe('the line about new units', () => {
  const day = (campaign: ICampaign) => {
    const result = createUnitMarketProcessor().process(
      campaign,
      campaign.currentDate,
    );
    const made = result.campaign as ICampaignWithCommand;
    const { news } = convertToLegacyDayReport({
      ...result,
      date: campaign.currentDate,
    } as unknown as Parameters<typeof convertToLegacyDayReport>[0]);
    return { count: made.unitMarket?.length ?? 0, news };
  };

  it('is in the day report when turned on', () => {
    const { count, news } = day(company({ reportMarketRestock: true }));
    expect(count).toBeGreaterThan(0);
    expect(news).toEqual([`New units are on offer: ${count}.`]);
  });

  it('is left out when turned off and in a save without the option', () => {
    expect(day(company({ reportMarketRestock: false })).news).toBeUndefined();
    expect(day(company()).news).toBeUndefined();
  });
});
