/**
 * Who a factory sells to, what it sells, and that it changes no other offer
 * (MekHQ e7adc2c6f AtBMonthlyUnitMarket.java:244-316).
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { loadFactionForces } from '@/constants/scenario/rats/factionForces';
import { createKeyedRandom } from '@/lib/campaign/utils/campaignRng';
import { NO_FACTION } from '@/lib/starmap/factionData';
import { factionNameOf } from '@/lib/starmap/factionNames';
import { loadStarMap, starMap } from '@/lib/starmap/starMap';
import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignType } from '@/types/campaign/CampaignType';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import {
  UnitMarketRarity,
  UnitMarketType,
} from '@/types/campaign/markets/marketTypes';

import type { IContractCrew } from '../../contracts/contractBase';

import { generateUnitOffers } from '../unitMarket';
import { unitMarketRolls } from '../unitMarketSellers';

beforeAll(async () => {
  await Promise.all([loadStarMap(), loadFactionForces()]);
});

/** One MechWarrior with these skills; 4/5 is Regular, 5/6 Green. */
function crewWith(gunnery: number, piloting: number): IContractCrew {
  const entry: ICampaignRosterEntry = {
    pilotId: 'person-001',
    pilotName: 'Test Person',
    status: CampaignPilotStatus.Active,
    primaryRole: CampaignPersonnelRole.PILOT,
    rankIndex: 0,
    wounds: 0,
    recoveryTime: 0,
    xp: 0,
    campaignXpEarned: 0,
    campaignKills: 0,
    campaignMissions: 0,
    hireDate: new Date('3020-01-01'),
    statblockData: { name: 'Test Person', gunnery, piloting },
    injuries: [],
  };
  return { entries: [entry], pilots: new Map() };
}

const regular = crewWith(4, 5);
const green = crewWith(6, 7);

/** A company on `date` in the system with this id. */
function company(
  currentSystemId: string,
  {
    type = CampaignType.MERCENARY,
    faction = type as string,
    date = '3025-06-01',
  } = {},
): ICampaign {
  const made = createCampaign('Test', faction, {}, type);
  return {
    ...made,
    id: 'campaign-001',
    rngSeed: 7,
    currentDate: new Date(`${date}T00:00:00Z`),
    currentSystemId,
    options: { ...made.options, unitMarketMethod: 'atb_monthly' },
  };
}

/** The id of the first system on the campaign's day that `test` accepts. */
function systemWhere(
  test: (codes: readonly string[]) => boolean,
  date = '3025-06-01',
): string {
  const found = starMap()
    .systemsOn(new Date(`${date}T00:00:00Z`))
    .find(({ factionCodes }) => test(factionCodes));
  if (!found) throw new Error('no such system');
  return found.id;
}

const heldOnlyBy = (code: string, date?: string) =>
  systemWhere((codes) => codes.length === 1 && codes[0] === code, date);

const factoryRolls = (campaign: ICampaign, crew?: IContractCrew) =>
  unitMarketRolls(campaign, '3025-06-01', () => 0.5, crew)
    .filter(({ marketType }) => marketType === UnitMarketType.FACTORY)
    .map(({ kind, rarity, priceModifier, faction }) => ({
      kind,
      rarity,
      priceModifier,
      faction,
    }));

describe('the factory of a system', () => {
  it('sells its owner’s units to a Regular company, a step above list price', () => {
    const line = { priceModifier: 2, faction: factionNameOf('LA') };
    expect(factoryRolls(company(heldOnlyBy('LA')), regular)).toEqual([
      { ...line, kind: 'mech', rarity: UnitMarketRarity.RARE },
      { ...line, kind: 'fighter', rarity: UnitMarketRarity.RARE },
      { ...line, kind: 'vehicle', rarity: UnitMarketRarity.COMMON },
      {
        ...line,
        kind: 'conventionalFighter',
        rarity: UnitMarketRarity.UNCOMMON,
      },
      { ...line, kind: 'battleArmor', rarity: UnitMarketRarity.RARE },
      { ...line, kind: 'infantry', rarity: UnitMarketRarity.UBIQUITOUS },
    ]);
  });

  it('sells nothing below Regular, or when nobody says who the people are', () => {
    const here = company(heldOnlyBy('LA'));
    expect(factoryRolls(here, green)).toEqual([]);
    expect(factoryRolls(here, { entries: [], pilots: new Map() })).toEqual([]);
    expect(factoryRolls(here)).toEqual([]);
  });

  it('is not there in a system nobody holds', () => {
    const empty = systemWhere((codes) =>
      codes.every((code) => NO_FACTION.includes(code)),
    );
    expect(factoryRolls(company(empty), regular)).toEqual([]);
  });

  it('of a Clan sells to no company that is not Clan', () => {
    const date = '3055-06-01';
    expect(
      factoryRolls(company(heldOnlyBy('CW', date), { date }), regular),
    ).toEqual([]);
  });
});

describe('the factory of a Clan', () => {
  const date = '3055-06-01';
  const wolves = (systemId: string, faction = factionNameOf('CW')) =>
    company(systemId, { type: CampaignType.CLAN, faction, date });

  it('sells to its own companies far below list price, whatever their rating', () => {
    const rolls = factoryRolls(wolves(heldOnlyBy('CW', date)), green);
    expect(rolls.map(({ kind, rarity }) => [kind, rarity])).toEqual([
      ['mech', UnitMarketRarity.VERY_COMMON],
      ['fighter', UnitMarketRarity.COMMON],
      ['vehicle', UnitMarketRarity.UNCOMMON],
      ['battleArmor', UnitMarketRarity.VERY_COMMON],
      ['infantry', UnitMarketRarity.UBIQUITOUS],
    ]);
    expect(new Set(rolls.map(({ priceModifier }) => priceModifier))).toEqual(
      new Set([-4]),
    );
    expect(new Set(rolls.map(({ faction }) => faction))).toEqual(
      new Set([factionNameOf('CW')]),
    );
  });

  it('sells nothing in another Clan’s system or an Inner Sphere one', () => {
    expect(factoryRolls(wolves(heldOnlyBy('CJF', date)), regular)).toEqual([]);
    expect(factoryRolls(wolves(heldOnlyBy('DC', date)), regular)).toEqual([]);
  });

  it('sells nothing to a Clan company that does not say which Clan it is', () => {
    const unnamed = wolves(heldOnlyBy('CW', date), CampaignType.CLAN);
    expect(factoryRolls(unnamed, regular)).toEqual([]);
  });
});

describe('the offers of a month with a factory', () => {
  const offers = (crew: IContractCrew) => {
    const systemId = heldOnlyBy('LA');
    return Array.from({ length: 12 }, (_, month) => {
      const campaign = {
        ...company(systemId),
        currentDate: new Date(Date.UTC(3025, month, 1)),
      };
      return generateUnitOffers(
        campaign,
        createKeyedRandom(campaign, `month-${month}`),
        crew,
      );
    });
  };

  it('keep every other offer as it was, and end with the factory’s', () => {
    const without = offers(green);
    const withFactory = offers(regular);
    withFactory.forEach((month, index) => {
      const others = without[index] ?? [];
      expect(month.slice(0, others.length)).toEqual(others);
      expect(
        month
          .slice(others.length)
          .every(({ marketType }) => marketType === UnitMarketType.FACTORY),
      ).toBe(true);
    });
    const sold = withFactory
      .flat()
      .filter(({ marketType }) => marketType === UnitMarketType.FACTORY);
    expect(sold.length).toBeGreaterThan(12);
    // 2d6 moves the price by at most three steps of 5% around 110%.
    for (const { pricePercent } of sold) {
      expect(pricePercent).toBeGreaterThanOrEqual(95);
      expect(pricePercent).toBeLessThanOrEqual(125);
    }
  });
});
