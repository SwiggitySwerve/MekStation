/**
 * MekHQ's extended parts modifier (unit/Unit.java:9056-9105) and spare parts
 * quirks (SparePartsQuirkMultiplier.java), on real unit files.
 */
import { readFileSync } from 'node:fs';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IForce } from '@/types/campaign/Force';
import type { IUnitMaxState } from '@/types/campaign/UnitCombatState';

import { monthlyPeacetimeCosts } from '@/lib/finances/peacetimeCost';
import { unitRunningCosts } from '@/lib/unit-cost/runningCosts';
import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignType } from '@/types/campaign/CampaignType';
import { maintenanceQuirksOf } from '@/utils/gameplay/quirkModifiers';

const design = (path: string): object =>
  JSON.parse(readFileSync(`public/data/units/${path}.json`, 'utf8')) as object;

const MAD_CAT = 'battlemechs/3-succession-wars/advanced/Mad Cat Prime';
const ATLAS_K = 'battlemechs/3-succession-wars/advanced/Atlas AS7-K';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const MANTICORE = 'vehicles/Manticore Heavy Tank';

/** The spare parts a month of one unit in a campaign of this year and side. */
function parts(
  path: string,
  year: number,
  set: {
    readonly off?: boolean;
    readonly faction?: string;
    readonly type?: CampaignType;
    readonly quirks?: readonly string[];
  } = {},
): number {
  const base = createCampaign('Test', set.faction ?? 'davion', {});
  const root = {
    id: base.rootForceId,
    name: 'Company',
    subForceIds: [],
    unitIds: ['unit'],
  } as unknown as IForce;
  const limits = {
    maintenanceQuirks: maintenanceQuirksOf(set.quirks ?? []),
    newPrice: {
      cBills: 1,
      upkeep: { tons: 1, runningCosts: unitRunningCosts(design(path)) },
    },
  } as unknown as IUnitMaxState;
  const campaign: ICampaign = {
    ...base,
    campaignType: set.type ?? base.campaignType,
    currentDate: new Date(`${year}-02-01T00:00:00.000Z`),
    forces: new Map([[root.id, root]]),
    unitMaxStates: { unit: limits },
    options: {
      ...base.options,
      runningCostsByTechnology: set.off ? undefined : true,
    },
  };
  return monthlyPeacetimeCosts(campaign).spareParts;
}

describe('spare parts by technology', () => {
  it('changes nothing while the option is absent', () => {
    expect(parts(MAD_CAT, 3025, { off: true })).toBe(750);
    expect(parts(MANTICORE, 3025, { off: true })).toBe(480);
  });

  it('charges a rating F Clan XL design by the year', () => {
    // Scarce x5, rating F x1.25, XL x2.5.
    expect(parts(MAD_CAT, 3025)).toBe(750 * 5 * 1.25 * 2.5);
    expect(parts(MAD_CAT, 2859)).toBe(750 * 1.25 * 2.5);
    expect(parts(MAD_CAT, 3040)).toBe(750 * 1.25 * 2.5);
    // A Clan unit: x5 from 3049, x4 from 3071.
    expect(parts(MAD_CAT, 3049)).toBe(750 * 1.25 * 2.5 * 5);
    expect(parts(MAD_CAT, 3071)).toBe(750 * 1.25 * 2.5 * 4);
  });

  it('spares Clan and ComStar forces the scarcity factor', () => {
    const plain = 750 * 1.25 * 2.5;
    expect(parts(MAD_CAT, 3025, { faction: 'comstar' })).toBe(plain);
    expect(parts(MAD_CAT, 3025, { type: CampaignType.CLAN })).toBe(plain);
  });

  it('charges a rating E XL design by the year', () => {
    // Rating E x1.1, XL x2.5, and x5 while scarce.
    expect(parts(ATLAS_K, 3025)).toBeCloseTo(1_000 * 5 * 1.1 * 2.5);
    expect(parts(ATLAS_K, 3045)).toBeCloseTo(1_000 * 1.1 * 2.5);
  });

  it('doubles a standard fusion combat vehicle and leaves a plain Mech', () => {
    expect(parts(MANTICORE, 3025)).toBe(480 * 2);
    expect(parts(ATLAS, 3025)).toBe(1_000);
  });
});

describe('spare parts quirks', () => {
  const atlas = (quirk: string) =>
    parts(ATLAS, 3025, { off: true, quirks: [quirk] });

  it('adds for years obsolete, and for unusual or common parts', () => {
    // x1.1, and 0.1 for each of the 3 full 20 years since 2950.
    expect(atlas('obsolete:2950')).toBe(1_400);
    expect(atlas('obsolete:3025')).toBe(1_100);
    expect(atlas('obsolete:2950,3000')).toBe(1_000);
    expect(atlas('non_standard')).toBe(2_000);
    expect(atlas('ubiquitous_is')).toBe(750);
    expect(atlas('ubiquitous_clan')).toBe(750);
  });
});
