/**
 * unitMarket.test.ts - Comprehensive tests for Unit Market system
 *
 * Tests cover:
 * - calculateItemCount: rarity-based item count formula
 * - calculatePricePercent: 2d6 price modifier mapping
 * - getMarketTypeQuality: quality grades per market type
 * - getEndOfMonth: end-of-month date calculation
 * - generateUnitOffers: full offer generation pipeline
 * - purchaseUnit: offer validation and purchase
 */

import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { IFinances } from '@/types/campaign/IFinances';

import {
  factionForceEntries,
  loadFactionForces,
} from '@/constants/scenario/rats/factionForces';
import {
  type ICampaign,
  createDefaultCampaignOptions,
} from '@/types/campaign/Campaign';
import { CampaignType } from '@/types/campaign/CampaignType';
import {
  createHostCoopSession,
  createGuestCoopSession,
} from '@/types/campaign/CoopSession';
import {
  ForceRole,
  FormationLevel,
  MissionStatus,
} from '@/types/campaign/enums';
import {
  UnitMarketRarity,
  UnitMarketType,
  type IUnitMarketOffer,
} from '@/types/campaign/markets/marketTypes';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';

import type { RandomFn } from '../../utils/campaignRng';

import {
  calculateItemCount,
  calculatePricePercent,
  getMarketTypeQuality,
  getEndOfMonth,
  generateUnitOffers,
  purchaseUnit,
  unitOfferPrice,
} from '../unitMarket';
import {
  UNIT_MARKET_DESIGNS,
  type IUnitMarketDesign,
} from '../unitMarketDesigns';

// =============================================================================
// Test Fixtures
// =============================================================================

beforeAll(loadFactionForces);

function createSeededRandom(seed: number): RandomFn {
  let state = seed;
  return () => {
    state = (1103515245 * state + 12345) & 0x7fffffff;
    return state / 0x7fffffff;
  };
}

function createTestCampaign(
  dateStr: string = '3025-06-15T00:00:00Z',
): ICampaign {
  return {
    id: 'campaign-001',
    name: 'Test Campaign',
    currentDate: new Date(dateStr),
    factionId: 'mercenary',
    forces: new Map([
      [
        'force-root',
        {
          id: 'force-root',
          name: 'Root',
          subForceIds: [],
          unitIds: [],
          forceType: ForceRole.STANDARD,
          formationLevel: FormationLevel.LANCE,
          createdAt: dateStr,
          updatedAt: dateStr,
        },
      ],
    ]),
    rootForceId: 'force-root',
    missions: new Map(),
    finances: {
      transactions: [],
      balance: new Money(12000000),
    } as IFinances,
    factionStandings: {},
    shoppingList: { items: [] },
    options: createDefaultCampaignOptions(),
    campaignType: CampaignType.MERCENARY,
    createdAt: '2026-01-26T10:00:00Z',
    updatedAt: '2026-01-26T10:00:00Z',
    // Per canonicalize-unit-combat-state PR-A: required ICampaign field.
    unitCombatStates: {},
  };
}

// =============================================================================
// Tests
// =============================================================================

const kindOf = (unitId: string) =>
  UNIT_MARKET_DESIGNS.find(({ id }) => id === unitId)!.kind;
const isVehicle = (unitId: string): boolean => kindOf(unitId) === 'vehicle';
const isMech = (unitId: string): boolean => kindOf(unitId) === 'mech';
/** 'Mechs and combat vehicles: what the market's own dice roll. */
const isMainDraw = ({ unitId }: IUnitMarketOffer): boolean =>
  isMech(unitId) || isVehicle(unitId);

/** An active contract, as an entry of a campaign's missions. */
const contract = (id: string, employerId: string, targetId: string) => {
  const made = createContract({
    id,
    name: id,
    employerId,
    targetId,
    status: MissionStatus.ACTIVE,
    endDate: '3070-12-31',
  });
  return [id, made] as const;
};

describe('Unit Market', () => {
  // ===========================================================================
  // calculateItemCount
  // ===========================================================================
  describe('calculateItemCount', () => {
    it('should produce range 1-6 for COMMON rarity (value 3)', () => {
      const results = new Set<number>();
      for (let seed = 0; seed < 100; seed++) {
        const random = createSeededRandom(seed);
        results.add(calculateItemCount(UnitMarketRarity.COMMON, random));
      }
      // COMMON (value 3): d6 + 3 - 3 = d6, range [1,6]
      Array.from(results).forEach((val) => {
        expect(val).toBeGreaterThanOrEqual(1);
        expect(val).toBeLessThanOrEqual(6);
      });
      expect(results.size).toBeGreaterThan(1);
    });

    it('should produce mostly 0 for MYTHIC rarity (value -1)', () => {
      let zeroCount = 0;
      const total = 100;
      for (let seed = 0; seed < total; seed++) {
        const random = createSeededRandom(seed);
        const count = calculateItemCount(UnitMarketRarity.MYTHIC, random);
        expect(count).toBeGreaterThanOrEqual(0);
        if (count === 0) zeroCount++;
      }
      // MYTHIC (value -1): d6 + (-1) - 3 = d6 - 4. Only d6=5 gives 1, d6=6 gives 2. Rest are 0.
      expect(zeroCount).toBeGreaterThan(50);
    });

    it('should produce range 8-13 for UBIQUITOUS rarity (value 10)', () => {
      const results = new Set<number>();
      for (let seed = 0; seed < 100; seed++) {
        const random = createSeededRandom(seed);
        results.add(calculateItemCount(UnitMarketRarity.UBIQUITOUS, random));
      }
      // UBIQUITOUS (value 10): d6 + 10 - 3 = d6 + 7, range [8,13]
      Array.from(results).forEach((val) => {
        expect(val).toBeGreaterThanOrEqual(8);
        expect(val).toBeLessThanOrEqual(13);
      });
    });

    it('should never return negative values', () => {
      const rarities = Object.values(UnitMarketRarity);
      for (const rarity of rarities) {
        for (let seed = 0; seed < 50; seed++) {
          const random = createSeededRandom(seed);
          expect(calculateItemCount(rarity, random)).toBeGreaterThanOrEqual(0);
        }
      }
    });

    it('should produce deterministic results with same seed', () => {
      const r1 = createSeededRandom(42);
      const r2 = createSeededRandom(42);
      expect(calculateItemCount(UnitMarketRarity.COMMON, r1)).toBe(
        calculateItemCount(UnitMarketRarity.COMMON, r2),
      );
    });

    it('should use correct formula: max(0, d6 + rarityValue - 3)', () => {
      // Force d6 = 1 by using random that returns 0.0
      const alwaysMin: RandomFn = () => 0.0;
      // d6=1, COMMON(3): 1+3-3=1
      expect(calculateItemCount(UnitMarketRarity.COMMON, alwaysMin)).toBe(1);
      // d6=1, MYTHIC(-1): 1+(-1)-3=-3 -> max(0,-3)=0
      expect(calculateItemCount(UnitMarketRarity.MYTHIC, alwaysMin)).toBe(0);
      // d6=1, UBIQUITOUS(10): 1+10-3=8
      expect(calculateItemCount(UnitMarketRarity.UBIQUITOUS, alwaysMin)).toBe(
        8,
      );
    });
  });

  // ===========================================================================
  // calculatePricePercent
  // ===========================================================================
  describe('calculatePricePercent', () => {
    it('should return values in range 85-115', () => {
      for (let seed = 0; seed < 100; seed++) {
        const random = createSeededRandom(seed);
        const price = calculatePricePercent(random);
        expect(price).toBeGreaterThanOrEqual(85);
        expect(price).toBeLessThanOrEqual(115);
      }
    });

    it('should be deterministic with same seed', () => {
      const r1 = createSeededRandom(42);
      const r2 = createSeededRandom(42);
      expect(calculatePricePercent(r1)).toBe(calculatePricePercent(r2));
    });

    it('should return 115 for roll of 2 (snake eyes)', () => {
      // Both dice = 1 when random returns 0.0
      const alwaysMin: RandomFn = () => 0.0;
      // d1=1, d2=1, roll=2, modifier=+3, price=100+15=115
      expect(calculatePricePercent(alwaysMin)).toBe(115);
    });

    it('should return 85 for roll of 12 (boxcars)', () => {
      // Both dice = 6 when random returns just under 1.0
      const alwaysMax: RandomFn = () => 0.999;
      // d1=6, d2=6, roll=12, modifier=-3, price=100-15=85
      expect(calculatePricePercent(alwaysMax)).toBe(85);
    });

    it('should return 100 for middle rolls (6-8)', () => {
      // Need d1+d2 in [6,8]. d1=3, d2=3 -> roll=6
      const fixedRandom: RandomFn = () => {
        return 0.4; // floor(0.4*6)+1 = 3
      };
      // d1=3, d2=3, roll=6, modifier=0, price=100
      expect(calculatePricePercent(fixedRandom)).toBe(100);
    });

    it('should produce variety across different seeds', () => {
      const prices = new Set<number>();
      for (let seed = 0; seed < 200; seed++) {
        prices.add(calculatePricePercent(createSeededRandom(seed)));
      }
      expect(prices.size).toBeGreaterThan(3);
    });
  });

  // ===========================================================================
  // getMarketTypeQuality
  // ===========================================================================
  describe('getMarketTypeQuality', () => {
    it('should return "C" for OPEN market', () => {
      const random = createSeededRandom(1);
      expect(getMarketTypeQuality(UnitMarketType.OPEN, random)).toBe('C');
    });

    it('should return "B" for EMPLOYER market', () => {
      const random = createSeededRandom(1);
      expect(getMarketTypeQuality(UnitMarketType.EMPLOYER, random)).toBe('B');
    });

    it('should return "C" for MERCENARY market', () => {
      const random = createSeededRandom(1);
      expect(getMarketTypeQuality(UnitMarketType.MERCENARY, random)).toBe('C');
    });

    it('should return "F" for FACTORY market', () => {
      const random = createSeededRandom(1);
      expect(getMarketTypeQuality(UnitMarketType.FACTORY, random)).toBe('F');
    });

    it('should return "F" for CIVILIAN market', () => {
      const random = createSeededRandom(1);
      expect(getMarketTypeQuality(UnitMarketType.CIVILIAN, random)).toBe('F');
    });

    it('should return "A" or "F" for BLACK_MARKET', () => {
      const results = new Set<string>();
      for (let seed = 0; seed < 100; seed++) {
        results.add(
          getMarketTypeQuality(
            UnitMarketType.BLACK_MARKET,
            createSeededRandom(seed),
          ),
        );
      }
      expect(results.size).toBe(2);
      expect(results.has('A')).toBe(true);
      expect(results.has('F')).toBe(true);
    });

    it('should return "A" for BLACK_MARKET on the low third of the die', () => {
      const lowRandom: RandomFn = () => 0.3;
      expect(getMarketTypeQuality(UnitMarketType.BLACK_MARKET, lowRandom)).toBe(
        'A',
      );
    });

    it('should return "F" for BLACK_MARKET on the other two thirds', () => {
      const highRandom: RandomFn = () => 0.4;
      expect(
        getMarketTypeQuality(UnitMarketType.BLACK_MARKET, highRandom),
      ).toBe('F');
    });
  });

  // ===========================================================================
  // getEndOfMonth
  // ===========================================================================
  describe('getEndOfMonth', () => {
    it('should return January 31st for a January date', () => {
      const date = new Date('3025-01-15T00:00:00Z');
      expect(getEndOfMonth(date)).toBe('3025-01-31');
    });

    it('should return February 28th for non-leap year', () => {
      const date = new Date('3025-02-10T00:00:00Z');
      expect(getEndOfMonth(date)).toBe('3025-02-28');
    });

    it('should return February 29th for leap year', () => {
      const date = new Date('3024-02-10T00:00:00Z');
      expect(getEndOfMonth(date)).toBe('3024-02-29');
    });

    it('should return April 30th for an April date', () => {
      const date = new Date('3025-04-01T00:00:00Z');
      expect(getEndOfMonth(date)).toBe('3025-04-30');
    });

    it('should return December 31st for a December date', () => {
      const date = new Date('3025-12-25T00:00:00Z');
      expect(getEndOfMonth(date)).toBe('3025-12-31');
    });

    it('should handle first day of month', () => {
      const date = new Date('3025-03-01T00:00:00Z');
      expect(getEndOfMonth(date)).toBe('3025-03-31');
    });

    it('should handle last day of month', () => {
      const date = new Date('3025-06-30T00:00:00Z');
      expect(getEndOfMonth(date)).toBe('3025-06-30');
    });
  });

  // ===========================================================================
  // generateUnitOffers
  // ===========================================================================
  describe('generateUnitOffers', () => {
    const offered = (date: string, campaignType: CampaignType) => {
      const campaign = { ...createTestCampaign(date), campaignType };
      const ids = new Set(
        Array.from({ length: 60 }, (_, seed) =>
          generateUnitOffers(campaign, createSeededRandom(seed + 1)),
        )
          .flat()
          .map(({ unitId }) => unitId),
      );
      return UNIT_MARKET_DESIGNS.filter(({ id }) => ids.has(id));
    };

    it('offers later designs once they are built, and older ones still', () => {
      const { MERCENARY } = CampaignType;
      const early = offered('3025-06-15T00:00:00Z', MERCENARY);
      expect(early.every(({ year }) => year <= 3025)).toBe(true);
      const late = offered('3065-06-15T00:00:00Z', MERCENARY);
      expect(late.some(({ year }) => year > 3050)).toBe(true);
      expect(late.some(({ year }) => year < 3025)).toBe(true);
      expect(late.every(({ year }) => year <= 3065)).toBe(true);
    });

    it('offers Clan designs to a Clan company and to nobody else', () => {
      const date = '3052-06-15T00:00:00Z';
      const clan = offered(date, CampaignType.CLAN);
      expect(clan.length).toBeGreaterThan(5);
      expect(clan.every((design) => design.clan)).toBe(true);
      expect(
        offered(date, CampaignType.MERCENARY).some((design) => design.clan),
      ).toBe(false);
    });

    it('should generate offers with valid structure', () => {
      const campaign = createTestCampaign();
      const offers = generateUnitOffers(campaign, createSeededRandom(42));

      expect(offers.length).toBeGreaterThan(0);
      for (const offer of offers) {
        expect(typeof offer.id).toBe('string');
        expect(offer.id.startsWith('umo-')).toBe(true);
        expect(typeof offer.unitId).toBe('string');
        expect(typeof offer.unitName).toBe('string');
        expect(Object.values(UnitMarketRarity)).toContain(offer.rarity);
        expect(Object.values(UnitMarketType)).toContain(offer.marketType);
        expect(typeof offer.quality).toBe('string');
        expect(offer.quality).toMatch(/^[A-F]$/);
        expect(typeof offer.pricePercent).toBe('number');
        // The market's own modifier moves the rolled 85-115 by five a point.
        const market = {
          [UnitMarketType.OPEN]: 5,
          [UnitMarketType.MERCENARY]: -5,
          [UnitMarketType.BLACK_MARKET]: -40,
          [UnitMarketType.CIVILIAN]: 10,
        }[
          offer.marketType as 'open' | 'mercenary' | 'black_market' | 'civilian'
        ];
        expect(offer.pricePercent).toBeGreaterThanOrEqual(85 + market);
        expect(offer.pricePercent).toBeLessThanOrEqual(115 + market);
        expect(typeof offer.baseCost).toBe('number');
        expect(offer.baseCost).toBeGreaterThan(0);
        expect(typeof offer.expirationDate).toBe('string');
      }
    });

    it('should set expiration to end of current month', () => {
      const campaign = createTestCampaign('3025-06-15T00:00:00Z');
      const offers = generateUnitOffers(campaign, createSeededRandom(42));

      for (const offer of offers) {
        expect(offer.expirationDate).toBe('3025-06-30');
      }
    });

    it('sells what the employer has only during a contract', () => {
      const markets = (campaign: ICampaign) =>
        Array.from(
          new Set(
            Array.from({ length: 40 }, (_, seed) =>
              generateUnitOffers(campaign, createSeededRandom(seed + 1)),
            )
              .flat()
              .map(({ marketType }) => marketType),
          ),
        ).sort();
      const idle = createTestCampaign();
      expect(markets(idle)).toEqual([
        UnitMarketType.BLACK_MARKET,
        UnitMarketType.CIVILIAN,
        UnitMarketType.MERCENARY,
        UnitMarketType.OPEN,
      ]);
      const contract = createContract({
        id: 'contract-1',
        name: 'Raid',
        employerId: 'davion',
        targetId: 'liao',
        status: MissionStatus.ACTIVE,
        endDate: '3025-12-31',
      });
      expect(
        markets({ ...idle, missions: new Map([[contract.id, contract]]) }),
      ).toEqual([
        UnitMarketType.BLACK_MARKET,
        UnitMarketType.CIVILIAN,
        UnitMarketType.EMPLOYER,
        UnitMarketType.MERCENARY,
        UnitMarketType.OPEN,
      ]);
      expect(markets({ ...idle, campaignType: CampaignType.CLAN })).toEqual([
        UnitMarketType.OPEN,
      ]);
    });

    it('counts a single offer as none', () => {
      // Every die shows two: uncommon 'Mechs roll 2 + 2 - 3 = 1 and very common
      // vehicles 2 + 4 - 3 = 3, in the open and in the mercenary market.
      const offers = generateUnitOffers(createTestCampaign(), () => 0.2).filter(
        isMainDraw,
      );
      expect(offers.map(({ unitId }) => isVehicle(unitId))).toEqual(
        Array(6).fill(true),
      );
    });

    it('offers vehicles after the Mechs, from the general list of their kind', () => {
      const offered = (campaign: ICampaign) =>
        Array.from({ length: 60 }, (_, seed) =>
          generateUnitOffers(campaign, createSeededRandom(seed + 1)),
        );
      const sold = (clan: boolean) =>
        UNIT_MARKET_DESIGNS.filter(
          (one) =>
            one.kind === 'vehicle' && one.clan === clan && one.year <= 3025,
        ).map(({ id }) => id);
      const campaign = createTestCampaign();
      for (const [months, designs] of [
        [offered(campaign), sold(false)],
        [offered({ ...campaign, campaignType: CampaignType.CLAN }), sold(true)],
      ] as const) {
        const vehicles = months.flat().filter((one) => isVehicle(one.unitId));
        expect(vehicles.length).toBeGreaterThan(20);
        expect(vehicles.filter((one) => !designs.includes(one.unitId))).toEqual(
          [],
        );
        for (const month of months) {
          // The black market rolls after all of this, 'Mechs first again.
          const kinds = month
            .filter(isMainDraw)
            .filter((one) => one.marketType !== UnitMarketType.BLACK_MARKET)
            .map((one) => isVehicle(one.unitId));
          expect(kinds).toEqual(kinds.toSorted((a, b) => +a - +b));
        }
      }
    });

    it('sells no design before its year', () => {
      const early = createTestCampaign('2480-06-15T00:00:00Z');
      const names = Array.from({ length: 40 }, (_, seed) =>
        generateUnitOffers(early, createSeededRandom(seed + 1)),
      )
        .flat()
        .filter(isMainDraw)
        .map(({ unitId }) => unitId);
      expect(new Set(names)).toEqual(
        new Set([
          'wasp-wsp-1a',
          'stinger-stg-3r',
          'archer-arc-2r',
          'vehicles:lrm-carrier',
          'vehicles:srm-carrier',
        ]),
      );
    });

    it('should produce deterministic results with same seed', () => {
      const campaign = createTestCampaign();
      const offers1 = generateUnitOffers(campaign, createSeededRandom(99));
      const offers2 = generateUnitOffers(campaign, createSeededRandom(99));

      expect(offers1.length).toBe(offers2.length);
      for (let i = 0; i < offers1.length; i++) {
        expect(offers1[i].id).toBe(offers2[i].id);
        expect(offers1[i].unitId).toBe(offers2[i].unitId);
        expect(offers1[i].unitName).toBe(offers2[i].unitName);
        expect(offers1[i].rarity).toBe(offers2[i].rarity);
        expect(offers1[i].marketType).toBe(offers2[i].marketType);
        expect(offers1[i].quality).toBe(offers2[i].quality);
        expect(offers1[i].pricePercent).toBe(offers2[i].pricePercent);
        expect(offers1[i].baseCost).toBe(offers2[i].baseCost);
      }
    });

    it('should generate unique IDs for each offer', () => {
      const campaign = createTestCampaign();
      const offers = generateUnitOffers(campaign, createSeededRandom(42));
      const ids = offers.map((o) => o.id);
      const uniqueIds = new Set(ids);
      expect(uniqueIds.size).toBe(ids.length);
    });
  });

  describe('faction unit tables', () => {
    const serving = (year: string, employer: string, target: string) => ({
      ...createTestCampaign(`${year}-06-15T00:00:00Z`),
      missions: new Map([contract('contract-1', employer, target)]),
    });
    /** The 'Mechs offered by the employer roll and by the salvage roll. */
    const rolled = (campaign: ICampaign) => {
      const employer = new Set<string>();
      const salvage = new Set<string>();
      for (let seed = 0; seed < 600; seed++) {
        const random = createSeededRandom(seed * 7919 + 1);
        for (const offer of generateUnitOffers(campaign, random)) {
          if (offer.marketType !== UnitMarketType.EMPLOYER) continue;
          if (!isMech(offer.unitId)) continue;
          // The dice move a price at most 15 from 95 (employer) or 110 (salvage).
          if (offer.pricePercent < 95) employer.add(offer.unitId);
          if (offer.pricePercent > 110) salvage.add(offer.unitId);
        }
      }
      return { employer, salvage };
    };
    const outside = (ids: Set<string>, code: string, year: number) => {
      const named = factionForceEntries(code, year).map(
        (entry) => entry.sourceUnitId,
      );
      return Array.from(ids).filter((id) => !named.includes(id));
    };

    it("sells the employer's units and the enemy's salvage", () => {
      const { employer, salvage } = rolled(serving('3050', 'Kurita', 'Davion'));
      expect(outside(employer, 'DC', 3050)).toEqual([]);
      expect(outside(salvage, 'FS', 3050)).toEqual([]);
      expect(employer).toContain('grand-dragon-drg-1g');
      expect(outside(employer, 'FS', 3050)).not.toEqual([]);
    });

    it('keeps the general list for a faction that holds no realm', () => {
      const general = UNIT_MARKET_DESIGNS.filter(
        (one) => !one.clan && !one.tableOnly && one.year <= 3050,
      ).map((one) => one.id);
      const { employer, salvage } = rolled(
        serving('3050', 'Kell Hounds', "Wolf's Dragoons"),
      );
      for (const ids of [employer, salvage]) {
        expect(ids.size).toBeGreaterThan(20);
        expect(Array.from(ids).filter((id) => !general.includes(id))).toEqual(
          [],
        );
      }
    });

    it('sells a table design only from the year it was built', () => {
      const before = rolled(serving('3023', 'Kurita', 'Liao')).employer;
      expect(before.size).toBeGreaterThan(0);
      expect(before).not.toContain('grand-dragon-drg-1g');
      expect(rolled(serving('3024', 'Kurita', 'Liao')).employer).toContain(
        'grand-dragon-drg-1g',
      );
    });

    it('never offers a table-only design from a general list', () => {
      const general = createTestCampaign('3050-06-15T00:00:00Z');
      const tableOnly = UNIT_MARKET_DESIGNS.filter((one) => one.tableOnly).map(
        (one) => one.id,
      );
      expect(tableOnly).not.toEqual([]);
      const offered = Array.from({ length: 600 }, (_, seed) =>
        generateUnitOffers(general, createSeededRandom(seed * 7919 + 1)),
      ).flat();
      expect(offered.filter((one) => tableOnly.includes(one.unitId))).toEqual(
        [],
      );
    });

    /** The Clan designs among a year of salvage from Clan Wolf. */
    const clanSalvage = (date: string, options: object = {}) => {
      const base = createTestCampaign(date);
      const campaign = {
        ...base,
        options: { ...base.options, partLimitsCount: true, ...options },
        missions: new Map([contract('contract-1', 'Kurita', 'Wolf')]),
      };
      const clan = UNIT_MARKET_DESIGNS.filter((one) => one.clan).map(
        (one) => one.id,
      );
      return Array.from({ length: 200 }, (_, seed) =>
        generateUnitOffers(campaign, createSeededRandom(seed * 7919 + 1)),
      )
        .flat()
        .filter((one) => clan.includes(one.unitId));
    };

    it('offers no Clan unit to others before the Battle of Tukayyid', () => {
      expect(clanSalvage('3052-05-20T00:00:00Z')).toEqual([]);
      expect(clanSalvage('3052-05-21T00:00:00Z')).not.toEqual([]);
    });

    it('offers no Clan unit when Clan equipment is not allowed, with or without a roll', () => {
      for (const useAcquisitionSystem of [true, false])
        expect(
          clanSalvage('3055-06-15T00:00:00Z', {
            allowClanEquipment: false,
            useAcquisitionSystem,
          }),
        ).toEqual([]);
    });

    it('reads the unchosen Clan limit of an older save as no limit', () => {
      expect(
        clanSalvage('3055-06-15T00:00:00Z', {
          allowClanEquipment: false,
          partLimitsCount: undefined,
        }),
      ).not.toEqual([]);
    });

    it('drops only the Clan offers, the others rolling as before', () => {
      const allowed = serving('3055', 'Kurita', 'Wolf');
      const refused = {
        ...allowed,
        options: {
          ...allowed.options,
          partLimitsCount: true,
          allowClanEquipment: false,
        },
      };
      const rolls = (campaign: ICampaign) =>
        Array.from({ length: 20 }, (_, seed) =>
          generateUnitOffers(campaign, createSeededRandom(seed * 7919 + 1)),
        )
          .flat()
          .map(({ unitId, quality, pricePercent }) => ({
            unitId,
            quality,
            pricePercent,
          }));
      const clan = UNIT_MARKET_DESIGNS.filter((one) => one.clan).map(
        (one) => one.id,
      );
      expect(rolls(refused)).toEqual(
        rolls(allowed).filter(({ unitId }) => !clan.includes(unitId)),
      );
      expect(rolls(refused).length).toBeLessThan(rolls(allowed).length);
    });

    it('rolls for every active contract, the same for the same day', () => {
      const campaign = {
        ...createTestCampaign('3050-06-15T00:00:00Z'),
        missions: new Map([
          contract('contract-1', 'Kurita', 'Davion'),
          contract('contract-2', 'Steiner', 'Liao'),
        ]),
      };
      // A die of four gives each of the four rare rolls two offers.
      const run = () => generateUnitOffers(campaign, () => 0.5);
      expect(
        run().filter(
          (one) =>
            one.marketType === UnitMarketType.EMPLOYER && isMech(one.unitId),
        ),
      ).toHaveLength(8);
      expect(run()).toEqual(run());
    });
  });

  describe('fighters and civilian vehicles', () => {
    const kind = (one: IUnitMarketOffer) => kindOf(one.unitId);
    /** The offers of one kind over many months of different dice. */
    const months = (
      wanted: IUnitMarketDesign['kind'],
      campaign: ICampaign = createTestCampaign(),
    ) =>
      Array.from({ length: 60 }, (_, rngSeed) =>
        generateUnitOffers(
          { ...campaign, rngSeed },
          createSeededRandom(rngSeed + 1),
        ).filter((one) => kind(one) === wanted),
      );

    it('follow every other offer and leave the market dice alone', () => {
      const campaign = createTestCampaign();
      const rolled = (die: number) => {
        let dice = 0;
        const offers = generateUnitOffers(campaign, () => {
          dice += 1;
          return die;
        });
        const later = offers.filter((one) => !isMainDraw(one));
        expect(offers.slice(offers.length - later.length)).toEqual(later);
        return { dice, later: later.map(({ unitId }) => unitId) };
      };
      const [low, high] = [rolled(0.2), rolled(0.99)];
      expect(low.later).not.toEqual([]);
      expect(low.later).toEqual(high.later);
    });

    it("sells fighters as often as 'Mechs, at each market's price", () => {
      const offers = months('fighter').flat();
      const rarities = new Map(
        offers.map(({ marketType, rarity }) => [marketType, rarity]),
      );
      expect(Object.fromEntries(rarities)).toEqual({
        [UnitMarketType.OPEN]: UnitMarketRarity.UNCOMMON,
        [UnitMarketType.MERCENARY]: UnitMarketRarity.UNCOMMON,
        [UnitMarketType.BLACK_MARKET]: UnitMarketRarity.VERY_RARE,
      });
      for (const { unitId, marketType, pricePercent } of offers) {
        expect(unitId.startsWith('aerospace:')).toBe(true);
        if (marketType !== UnitMarketType.BLACK_MARKET) continue;
        expect(pricePercent).toBeLessThanOrEqual(75);
      }
      const clan = months('fighter', {
        ...createTestCampaign(),
        campaignType: CampaignType.CLAN,
      }).flat();
      expect(clan.length).toBeGreaterThan(20);
      expect(
        clan.filter(({ unitName }) => !unitName.endsWith(' Prime')),
      ).toEqual([]);
    });

    it('sells conventional fighters as each seller of MekHQ does', () => {
      const contracted = {
        ...createTestCampaign(),
        missions: new Map([contract('contract-1', 'Kurita', 'Davion')]),
      };
      const offers = months('conventionalFighter', contracted).flat();
      // The employer's own fighters are cheaper by 5%, its salvage dearer by
      // 10% (AtBMonthlyUnitMarket.java:130, 181, 203, 239, 337).
      const prices = (seller: UnitMarketType) =>
        offers
          .filter(({ marketType }) => marketType === seller)
          .map(({ pricePercent }) => pricePercent);
      expect(
        Object.fromEntries(
          offers.map(({ marketType, rarity }) => [marketType, rarity]),
        ),
      ).toEqual({
        [UnitMarketType.OPEN]: UnitMarketRarity.COMMON,
        [UnitMarketType.EMPLOYER]: UnitMarketRarity.UNCOMMON,
        [UnitMarketType.MERCENARY]: UnitMarketRarity.UNCOMMON,
        [UnitMarketType.BLACK_MARKET]: UnitMarketRarity.RARE,
      });
      expect(Math.min(...prices(UnitMarketType.OPEN))).toBeGreaterThanOrEqual(
        90,
      );
      expect(Math.max(...prices(UnitMarketType.BLACK_MARKET))).toBeLessThan(80);
      expect(Math.max(...prices(UnitMarketType.EMPLOYER))).toBeGreaterThan(115);
      expect(Math.min(...prices(UnitMarketType.EMPLOYER))).toBeLessThan(90);
      for (const { unitId } of offers) expect(unitId).toMatch(/^aerospace:/);
    });

    it('sells small craft now and then, on the open market alone', () => {
      const every = (campaignType: CampaignType) =>
        months('smallCraft', { ...createTestCampaign(), campaignType });
      for (const type of [CampaignType.MERCENARY, CampaignType.CLAN]) {
        const all = every(type);
        const offers = all.flat();
        // A d6 of 4 or more gives 2 to 4 of them (:139).
        expect(all.filter((month) => month.length > 0).length).toBeLessThan(45);
        expect(offers.length).toBeGreaterThan(20);
        for (const { marketType, rarity, pricePercent, unitId } of offers) {
          expect(marketType).toBe(UnitMarketType.OPEN);
          expect(rarity).toBe(UnitMarketRarity.RARE);
          expect(pricePercent).toBeGreaterThanOrEqual(95);
          expect(
            UNIT_MARKET_DESIGNS.find(({ id }) => id === unitId)?.clan,
          ).toBe(type === CampaignType.CLAN);
        }
      }
    });

    it('lists both after every offer there was before them', () => {
      const offers = Array.from({ length: 20 }, (_, rngSeed) =>
        generateUnitOffers({ ...createTestCampaign(), rngSeed }, () => 0.99),
      );
      const added = ['conventionalFighter', 'smallCraft'];
      for (const month of offers) {
        const kinds = month.map((one) => added.includes(kind(one)));
        expect(kinds).toEqual(kinds.toSorted((a, b) => +a - +b));
        expect(kinds).toContain(true);
      }
    });

    it('sells civilian vehicles in quantity, new and dear', () => {
      for (const month of months('civilian')) {
        // d6 + 10 - 3 of them (AtBMonthlyUnitMarket.java:115-117).
        expect(month.length).toBeGreaterThanOrEqual(8);
        expect(month.length).toBeLessThanOrEqual(13);
        for (const offer of month) {
          expect(offer.marketType).toBe(UnitMarketType.CIVILIAN);
          expect(offer.quality).toBe('F');
          // 2d6 moves 100 by 15; the market adds 10.
          expect(offer.pricePercent).toBeGreaterThanOrEqual(95);
          expect(offer.pricePercent).toBeLessThanOrEqual(125);
        }
      }
    });
  });

  describe('infantry and battle armor', () => {
    const months = (
      wanted: 'infantry' | 'battleArmor',
      campaign: ICampaign = createTestCampaign(),
    ) =>
      Array.from({ length: 60 }, (_, rngSeed) =>
        generateUnitOffers(
          { ...campaign, rngSeed, currentDate: new Date('3062-03-15') },
          createSeededRandom(rngSeed + 1),
        ).filter((one) => kindOf(one.unitId) === wanted),
      );

    it('sells platoons everywhere in quantity and squads like Mechs', () => {
      const rarities = (wanted: 'infantry' | 'battleArmor') =>
        Object.fromEntries(
          months(wanted)
            .flat()
            .map(({ marketType, rarity }) => [marketType, rarity]),
        );
      expect(rarities('infantry')).toEqual({
        [UnitMarketType.OPEN]: UnitMarketRarity.UBIQUITOUS,
        [UnitMarketType.MERCENARY]: UnitMarketRarity.UBIQUITOUS,
        [UnitMarketType.BLACK_MARKET]: UnitMarketRarity.UBIQUITOUS,
      });
      expect(rarities('battleArmor')).toEqual({
        [UnitMarketType.OPEN]: UnitMarketRarity.UNCOMMON,
        [UnitMarketType.MERCENARY]: UnitMarketRarity.UNCOMMON,
        [UnitMarketType.BLACK_MARKET]: UnitMarketRarity.VERY_RARE,
      });
      for (const { unitId, marketType, pricePercent } of [
        ...months('infantry').flat(),
        ...months('battleArmor').flat(),
      ]) {
        expect(unitId).toMatch(/^(infantry|battlearmor):/);
        if (marketType !== UnitMarketType.BLACK_MARKET) continue;
        expect(pricePercent).toBeLessThanOrEqual(75);
      }
    });

    it('sells a company the troops of its own technology', () => {
      const names = months('battleArmor', {
        ...createTestCampaign(),
        campaignType: CampaignType.CLAN,
      })
        .flat()
        .map(({ unitName }) => unitName);
      expect(names.length).toBeGreaterThan(20);
      expect(names.filter((name) => !name.startsWith('Elemental'))).toEqual([]);
    });

    it('offers no Inner Sphere battle armor before it is built', () => {
      expect(
        generateUnitOffers(createTestCampaign(), () => 0.99).filter(
          (one) => kindOf(one.unitId) === 'battleArmor',
        ),
      ).toEqual([]);
    });

    it('buys a platoon at its price', () => {
      const campaign = createTestCampaign();
      const offers = generateUnitOffers(campaign, createSeededRandom(1));
      // The cheapest platoon; a black market seller might cheat.
      const offer = offers
        .filter(
          (one) =>
            kindOf(one.unitId) === 'infantry' &&
            one.marketType !== UnitMarketType.BLACK_MARKET,
        )
        .toSorted((a, b) => unitOfferPrice(a) - unitOfferPrice(b))[0]!;
      const bought = purchaseUnit(campaign, offer.id, offers);
      expect(bought).toMatchObject({
        success: true,
        cost: unitOfferPrice(offer),
      });
      // It may take days to arrive.
      const delivered = (bought.campaign as ICampaignWithCommand)
        .unitDeliveries;
      expect([
        ...bought.campaign!.forces.get(campaign.rootForceId)!.unitIds,
        ...(delivered ?? []).map(({ unitId }) => unitId),
      ]).toContain(bought.unitId);
    });
  });

  // ===========================================================================
  // black market
  // ===========================================================================
  describe('black market', () => {
    const isBlack = (one: IUnitMarketOffer) =>
      one.marketType === UnitMarketType.BLACK_MARKET;

    it('sells after every other market, cheap, to a company that is not Clan', () => {
      // Every die shows six: three 'Mechs (very rare), four vehicles (rare).
      const offers = generateUnitOffers(
        createTestCampaign(),
        () => 0.99,
      ).filter(isMainDraw);
      const black = offers.filter(isBlack);
      expect(offers.slice(-black.length)).toEqual(black);
      expect(black.map(({ rarity }) => rarity)).toEqual([
        ...Array(3).fill(UnitMarketRarity.VERY_RARE),
        ...Array(4).fill(UnitMarketRarity.RARE),
      ]);
      expect(black.map(({ unitId }) => isVehicle(unitId))).toEqual([
        ...Array(3).fill(false),
        ...Array(4).fill(true),
      ]);
      // 2d6 of twelve is -3, the market -8: 100 - 11 * 5.
      expect(black.every(({ pricePercent }) => pricePercent === 45)).toBe(true);
      expect(
        generateUnitOffers(
          { ...createTestCampaign(), campaignType: CampaignType.CLAN },
          () => 0.99,
        ).filter(isBlack),
      ).toEqual([]);
    });

    const offerOf = (n: number): IUnitMarketOffer => ({
      id: `umo-campaign-001-3025-06-01-${n}`,
      unitId: 'locust-lct-1v',
      unitName: 'Locust LCT-1V',
      rarity: UnitMarketRarity.VERY_RARE,
      marketType: UnitMarketType.BLACK_MARKET,
      quality: 'F',
      pricePercent: 100,
      baseCost: 1_000_001,
      expirationDate: '3025-06-30',
    });
    const buy = (offer: IUnitMarketOffer, campaign = createTestCampaign()) =>
      purchaseUnit(
        { ...campaign, unitMarket: [offer] } as ICampaignWithCommand,
        offer.id,
        [offer],
      );

    it('cheats one buyer in three, who loses all or half and gets no unit', () => {
      const bought = Array.from({ length: 300 }, (_, n) => buy(offerOf(n)));
      expect(bought.every(({ success }) => success)).toBe(true);
      const cheated = bought.filter(({ swindled }) => swindled);
      expect(cheated.length).toBeGreaterThan(70);
      expect(cheated.length).toBeLessThan(130);
      expect(new Set(cheated.map(({ cost }) => cost))).toEqual(
        new Set([1_000_001, 500_001]),
      );
      const [first] = cheated;
      const after = first.campaign as ICampaignWithCommand;
      expect(first.unitId).toBeUndefined();
      expect(after.forces.get('force-root')?.unitIds).toEqual([]);
      expect(after.unitMaintenance ?? {}).toEqual({});
      expect(after.unitMarket).toEqual([]);
      expect(after.finances.balance.amount).toBe(12_000_000 - first.cost!);
      expect(after.finances.transactions).toEqual([
        expect.objectContaining({
          amount: new Money(first.cost!),
          description: 'Swindled: Locust LCT-1V, no unit delivered',
        }),
      ]);
    });

    it('decides the same for the same campaign and offer, whenever it is bought', () => {
      const outcomes = (rngSeed: number, date: string) =>
        Array.from({ length: 40 }, (_, n) =>
          buy(offerOf(n), {
            ...createTestCampaign(date),
            rngSeed,
          } as ICampaign),
        ).map(({ swindled, cost }) => [swindled, cost]);
      const first = outcomes(7, '3025-06-02T00:00:00Z');
      expect(outcomes(7, '3025-06-29T00:00:00Z')).toEqual(first);
      expect(outcomes(8, '3025-06-02T00:00:00Z')).not.toEqual(first);
    });

    it('cheats nobody elsewhere, and asks for the whole price first', () => {
      for (let n = 0; n < 40; n++) {
        const open = { ...offerOf(n), marketType: UnitMarketType.OPEN };
        expect(buy(open).swindled).toBeUndefined();
        const poor = createTestCampaign();
        const refused = buy(offerOf(n), {
          ...poor,
          finances: { transactions: [], balance: new Money(600_000) },
        });
        expect(refused).toEqual({
          success: false,
          reason: 'Insufficient funds',
        });
      }
    });
  });

  // ===========================================================================
  // purchaseUnit
  // ===========================================================================
  describe('purchaseUnit', () => {
    it('records one purchase and consumes its offer, even when a stale caller repeats it', () => {
      const campaign = createTestCampaign();
      const offers = generateUnitOffers(campaign, createSeededRandom(42));
      const offer = offers[0];
      const first = purchaseUnit(
        { ...campaign, unitMarket: offers } as ICampaignWithCommand,
        offer.id,
        offers,
      );
      expect(first.success).toBe(true);
      expect(first.reason).toBeUndefined();
      if (!first.campaign) throw new Error('Expected purchase');
      expect(first.campaign.finances.transactions).toEqual([
        expect.objectContaining({
          id: `tx-purchase-${offer.id}`,
          amount: new Money(first.cost ?? 0),
        }),
      ]);
      expect(
        (first.campaign as ICampaignWithCommand).unitMarket?.some(
          (o) => o.id === offer.id,
        ),
      ).toBe(false);
      expect(purchaseUnit(first.campaign, offer.id, offers).success).toBe(
        false,
      );
      expect(campaign.finances.transactions).toEqual([]);
    });

    it('lets the co-op host buy and refuses a co-op guest', () => {
      const base = createTestCampaign();
      const offers = generateUnitOffers(base, createSeededRandom(42));
      const guest = {
        ...base,
        coopSession: createGuestCoopSession('match', 'ABCDEF'),
      };
      const before = JSON.stringify(guest);
      expect(purchaseUnit(guest, offers[0].id, offers)).toEqual({
        success: false,
        reason:
          'Only the host buys and sells units. You can look at the offers.',
      });
      expect(JSON.stringify(guest)).toBe(before);
      expect(
        purchaseUnit(
          { ...base, coopSession: createHostCoopSession('ABCDEF', 'match') },
          offers[0].id,
          offers,
        ).success,
      ).toBe(true);
    });

    it('refuses an expired offer and a missing root force without charging', () => {
      const campaign = createTestCampaign();
      const offers = generateUnitOffers(campaign, createSeededRandom(42));
      expect(
        purchaseUnit(
          { ...campaign, currentDate: new Date('3025-07-01') },
          offers[0].id,
          offers,
        ).success,
      ).toBe(false);
      expect(
        purchaseUnit({ ...campaign, forces: new Map() }, offers[0].id, offers)
          .success,
      ).toBe(false);
      expect(campaign.finances.transactions).toEqual([]);
    });

    it('should return failure when offer not found', () => {
      const campaign = createTestCampaign();
      const offers = generateUnitOffers(campaign, createSeededRandom(42));
      const result = purchaseUnit(campaign, 'nonexistent-id', offers);
      expect(result.success).toBe(false);
      expect(result.reason).toBe('Offer not found');
    });

    it('should return failure for empty offers list', () => {
      const campaign = createTestCampaign();
      const result = purchaseUnit(campaign, 'any-id', []);
      expect(result.success).toBe(false);
      expect(result.reason).toBe('Offer not found');
    });

    it('should find the correct offer by ID', () => {
      const campaign = createTestCampaign();
      const offers = generateUnitOffers(campaign, createSeededRandom(42));
      // Purchase the last offer specifically
      const lastOffer = offers[offers.length - 1];
      const result = purchaseUnit(campaign, lastOffer.id, offers);
      expect(result.success).toBe(true);
    });

    it('should debit the offer price and add the unit to the root force', () => {
      const campaign = {
        ...createTestCampaign(),
        forces: new Map([
          [
            'force-root',
            {
              id: 'force-root',
              name: 'Root Force',
              parentForceId: undefined,
              subForceIds: [],
              unitIds: [],
              forceType: ForceRole.STANDARD,
              formationLevel: FormationLevel.LANCE,
              createdAt: '3025-01-01T00:00:00.000Z',
              updatedAt: '3025-01-01T00:00:00.000Z',
            },
          ],
        ]),
        finances: {
          transactions: [],
          balance: new Money(2_000_000),
        },
      };
      const offer = {
        id: 'offer-locust',
        unitId: 'locust-lct-1v',
        unitName: 'Locust LCT-1V',
        rarity: UnitMarketRarity.COMMON,
        marketType: UnitMarketType.OPEN,
        quality: 'C',
        pricePercent: 100,
        baseCost: 1_512_000,
        expirationDate: '3025-06-30',
      };

      const result = purchaseUnit(campaign, offer.id, [offer]);

      expect(result.success).toBe(true);
      expect(result.campaign?.finances.balance.amount).toBe(488_000);
      expect(result.campaign?.forces.get('force-root')?.unitIds).toContain(
        'bought-offer-locust',
      );
      expect(result.campaign?.unitMaintenance).toEqual({
        'bought-offer-locust': { quality: 'C', cycleDays: 0 },
      });
    });

    it('should reject purchases that exceed the campaign balance', () => {
      const campaign = {
        ...createTestCampaign(),
        finances: {
          transactions: [],
          balance: new Money(100_000),
        },
      };
      const offer = generateUnitOffers(
        createTestCampaign(),
        createSeededRandom(42),
      )[0];

      const result = purchaseUnit(campaign, offer.id, [offer]);

      expect(result.success).toBe(false);
      expect(result.reason).toBe('Insufficient funds');
      expect(result.campaign).toBeUndefined();
    });
  });
});
