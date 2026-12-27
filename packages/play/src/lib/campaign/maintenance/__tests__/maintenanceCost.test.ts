/** What each maintenance cost method charges, and that forecasts agree. */
import { readFileSync } from 'node:fs';

import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IUnitMaxState } from '@/types/campaign/UnitCombatState';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { maintenanceToday } from '@/lib/finances/FinanceService';
import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignType } from '@/types/campaign/CampaignType';
import { Money } from '@/types/campaign/Money';
import { usedPriceShare } from '@/types/campaign/options/usedPrices';
import { allCampaignOptionSections } from '@/types/campaign/options/workingOptions';
import { PartQuality } from '@/types/campaign/quality/PartQuality';

import { createTestForce } from '../../__tests__/marketCampaign.test-helpers';
import { selectDailyCostProjection } from '../../dailyCostProjection';
import { processDailyCosts } from '../../dailyCostsProcessing';
import { unitMaxStateFromAdapted } from '../../maxState/unitMaxStateResolver';
import { unitNewPrice } from '../../maxState/unitNewPrice';

const unitFile = (path: string): unknown =>
  JSON.parse(readFileSync(`public/data/units/${path}.json`, 'utf8'));
const locust = unitFile('battlemechs/1-age-of-war/standard/Locust LCT-1V');
const strikeVtol = unitFile('vehicles/Aeron Strike VTOL');
const scorpion = unitFile('vehicles/Scorpion Light Tank');

/** A unit's limits as the campaign keeps them, from its bundled file. */
function limits(design: unknown): IUnitMaxState {
  const newPrice = unitNewPrice(design);
  expect(newPrice).toBeDefined();
  return unitMaxStateFromAdapted(
    'unit',
    adaptUnitFromData(design as IFullUnit),
    { newPrice },
  );
}

/** A campaign of one unit, `unit`, with these limits or none. */
function company(
  maxState: IUnitMaxState | undefined,
  options: Partial<ICampaign['options']> = {},
  arrivesOn?: string,
): ICampaign {
  const base = createCampaign('Test', 'davion', {}, CampaignType.MERCENARY);
  const root = createTestForce(
    base.rootForceId,
    'Company',
    undefined,
    [],
    ['unit'],
  );
  return {
    ...base,
    currentDate: new Date('3025-01-01T00:00:00.000Z'),
    arrivesOn,
    forces: new Map([[root.id, root]]),
    unitMaxStates: maxState ? { unit: maxState } : {},
    finances: { transactions: [], balance: new Money(10000) },
    options: { ...base.options, ...options },
  };
}

/** The day's exact cost, after checking the charge and forecast round it. */
function charged(campaign: ICampaign): number {
  const exact = maintenanceToday(campaign).costOf(['unit'], 1);
  const { costs, finances } = processDailyCosts(campaign, []);
  expect(costs.maintenance.amount).toBe(Math.round(exact));
  expect(finances.balance.amount).toBe(
    campaign.finances.balance.amount - Math.round(exact),
  );
  expect(
    selectDailyCostProjection(campaign, [], new Map()).perDay.find(
      ({ id }) => id === 'maintenance',
    )?.amount ?? 0,
  ).toBe(Math.round(exact));
  return exact;
}

/** C-bills and cents, as `Money` rounds. */
const cents = (amount: number): number => new Money(amount).amount;

const byUnit = { maintenanceCostMethod: 'byUnit' } as const;
const byPrice = { maintenanceCostMethod: 'byPrice' } as const;
const flat = { maintenanceCostMethod: 'flat' } as const;

/** A unit's price and upkeep facts alone, which is all a charge reads. */
function priced(path: string): IUnitMaxState {
  const newPrice = unitNewPrice(unitFile(path));
  expect(newPrice).toBeDefined();
  return {
    unitId: 'unit',
    maxArmorPerLocation: {},
    maxStructurePerLocation: {},
    maxAmmoPerBin: {},
    newPrice,
  };
}

const achileus = 'battlearmor/Achileus Light Battle Armor [David]';
const platoon = 'infantry/clan-jump-point-er-laser-advanced';
const madCat = 'battlemechs/3-succession-wars/advanced/Mad Cat Prime';

describe('maintenance cost method', () => {
  it('is MekHQ by kind for a new campaign, and flat for an older save', () => {
    const mech = limits(locust);
    expect(company(mech).options.maintenanceCostMethod).toBe('byUnit');
    const older = company(mech, { maintenanceCostMethod: undefined });
    expect(charged(older)).toBe(100);
    const fields = allCampaignOptionSections(
      older.options,
      older.options,
    ).flatMap((section) => section.fields);
    expect(
      fields.find((one) => one.id === 'maintenanceCostMethod')?.value,
    ).toBe('flat');
  });

  it('charges a quarter of a day of the weekly cost by kind', () => {
    // 75, 25 and 65 C-bills a week: 28 quiet days make one week's cost.
    expect(charged(company(limits(locust), byUnit))).toBe(cents(75 / 28));
    expect(charged(company(limits(scorpion), byUnit))).toBe(cents(25 / 28));
    expect(charged(company(limits(strikeVtol), byUnit))).toBe(cents(65 / 28));
  });

  it("charges a share of the unit's price a year", () => {
    const mech = limits(locust);
    const tank = limits(scorpion);
    const vtol = limits(strikeVtol);
    const day = (price: number, share: number) =>
      cents((price * share) / 52 / 28);
    expect(charged(company(mech, byPrice))).toBe(
      day(mech.newPrice!.cBills, 0.02),
    );
    expect(charged(company(tank, byPrice))).toBe(
      day(tank.newPrice!.cBills, 0.015),
    );
    expect(charged(company(vtol, byPrice))).toBe(
      day(vtol.newPrice!.cBills, 0.02),
    );
    expect(
      charged(company(mech, { ...byPrice, innerSphereUnitPriceMultiplier: 3 })),
    ).toBe(day(mech.newPrice!.cBills * 3, 0.02));
  });

  it('charges the flat amount for a unit without data, by every method', () => {
    for (const method of [flat, byUnit, byPrice])
      expect(charged(company(undefined, method))).toBe(100);
    expect(charged(company(limits(locust), flat))).toBe(100);
  });

  it.each([
    ['a battle armor squad of 4', `${achileus}(Sqd4)`, 200],
    ['a battle armor squad of 5', `${achileus}(Sqd5)`, 250],
    ['an infantry platoon of 4 squads', platoon, 40],
    ["an Omni 'Mech", madCat, 100],
    ['an aerospace fighter', 'aerospace/Aeshna Heavy Drone Fighter', 65],
    ['an OmniFighter', 'aerospace/Avar A', 125],
    [
      'a conventional fighter',
      'aerospace/Bluehawk Combat Support Fighter MSF-42',
      50,
    ],
  ])('charges %s its own week', (_what, path, weekly) => {
    // A new campaign does not maintain conventional infantry; this one does.
    const options = { ...byUnit, techniciansMaintainInfantry: true };
    expect(charged(company(priced(path), options))).toBe(cents(weekly / 28));
  });

  it('takes 3 percent a year of a conventional fighter', () => {
    const fighter = priced('aerospace/Bluehawk Combat Support Fighter MSF-42');
    expect(charged(company(fighter, byPrice))).toBe(
      cents((fighter.newPrice!.cBills * 0.03) / 52 / 28),
    );
  });

  it('takes the share of the sale value when contracts pay by it', () => {
    const mech = limits(locust);
    const worn: ICampaign = {
      ...company(mech, { ...byPrice, contractPayBySaleValue: true }),
      unitMaintenance: { unit: { quality: PartQuality.A, cycleDays: 0 } },
    };
    const share = usedPriceShare(worn.options, PartQuality.A);
    expect(share).not.toBe(1);
    expect(charged(worn)).toBe(
      cents((Math.round(mech.newPrice!.cBills * share) * 0.02) / 52 / 28),
    );
  });

  it('charges nothing for infantry nobody has to maintain', () => {
    const off = { techniciansMaintainInfantry: false };
    for (const method of [flat, byUnit, byPrice])
      expect(charged(company(priced(platoon), { ...method, ...off }))).toBe(0);
    expect(
      charged(company(priced(`${achileus}(Sqd4)`), { ...byUnit, ...off })),
    ).toBe(cents(200 / 28));
    expect(
      charged(
        company(priced(platoon), {
          ...byUnit,
          techniciansMaintainInfantry: undefined,
        }),
      ),
    ).toBe(cents(40 / 28));
  });

  it('charges the flat amount for a squad without a known count', () => {
    const squad = priced(`${achileus}(Sqd4)`);
    const { upkeep: _, ...newPrice } = squad.newPrice!;
    expect(charged(company({ ...squad, newPrice }, byUnit))).toBe(100);
  });

  it('spares large craft the transit number', () => {
    const away = '3025-01-05T00:00:00.000Z';
    const free = { ...byUnit, transitMaintenanceCostMultiplier: 0 };
    const mech = limits(locust);
    const ship: IUnitMaxState = {
      ...mech,
      newPrice: { cBills: 1, priceGroup: 'dropShip/spheroid/small' },
    };
    expect(charged(company(mech, free, away))).toBe(0);
    expect(charged(company(ship, free, away))).toBe(cents(500 / 28));
  });

  it('rounds the force once, not each unit', () => {
    const campaign = company(limits(scorpion), byUnit);
    const ids = Array<string>(28).fill('unit');
    expect(maintenanceToday(campaign).costOf(ids, 1)).toBe(25);
  });
});
