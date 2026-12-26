/**
 * How large a company is for an employer's journey money: MekHQ's contract
 * scale, 1 for each begun 20,500 Battle Value in combat formations (MekHQ
 * e7adc2c ChaosContractDeterminationScale.java:51-53, :117-133, :215-217). A
 * unit counts with the value of its design, undamaged and without its pilot.
 *
 * A campaign does not hold Battle Values, and offers are made where nothing can
 * be fetched, so they are read before the days that need them and kept here.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import {
  parseUnitReference,
  type IUnitIndexEntry,
  type UnitFamily,
} from '@/types/unit/UnitIndex';

import { readCanonicalIndexWithBV } from '../bays/readCanonicalIndexWithBV';
import { readCustomUnitBattleValues } from '../bays/readCustomUnitBattleValues';
import { combatUnitIds } from './contractBase';
import { hasRealJourneys } from './journeyOption';

const BATTLE_VALUE_PER_SCALE = 20_500;

/** By campaign and unit: the design last read, and its Battle Value. */
const known = new Map<
  string,
  { readonly design: string; readonly bv: number }
>();

const keyOf = (campaign: ICampaign, unitId: string): string =>
  `${campaign.id}:${unitId}`;

const designOf = (unit: IRosterUnitProjection): string =>
  `${unit.unitSource}:${unit.unitRef}@${unit.sourceVersion}`;

/**
 * Reads the Battle Values the next offers need; null when there is nothing to
 * read. A unit whose value cannot be read counts as 0 until the page is loaded
 * again. Never rejects.
 */
export function loadCompanyBattleValues(
  campaign: ICampaign,
  units: readonly IRosterUnitProjection[],
): Promise<void> | null {
  if (!hasRealJourneys(campaign.options)) return null;
  const unread = units.filter(
    (unit) =>
      known.get(keyOf(campaign, unit.unitId))?.design !== designOf(unit),
  );
  if (unread.length === 0) return null;
  const familyOf = ({ unitRef = '' }: IRosterUnitProjection): UnitFamily =>
    parseUnitReference(unitRef).family ?? 'battlemechs';
  const families = new Set(
    unread.filter((unit) => unit.unitSource !== 'custom').map(familyOf),
  );
  return Promise.all([
    Promise.all(Array.from(families, readCanonicalIndexWithBV)),
    readCustomUnitBattleValues(campaign.id, unread).catch(
      () => new Map<string, number>(),
    ),
  ]).then(([indexes, custom]) => {
    const listed = new Map(
      indexes.flat().map((row: IUnitIndexEntry) => [row.id, row.bv]),
    );
    for (const unit of unread)
      known.set(keyOf(campaign, unit.unitId), {
        design: designOf(unit),
        bv: custom.get(unit.unitId) ?? listed.get(unit.unitRef ?? '') ?? 0,
      });
  });
}

/** 0 without a unit in a combat formation, else at least 1. */
export function companyScale(campaign: ICampaign): number {
  const unitIds = combatUnitIds(campaign);
  if (unitIds.length === 0) return 0;
  const total = unitIds.reduce(
    (sum, unitId) => sum + (known.get(keyOf(campaign, unitId))?.bv ?? 0),
    0,
  );
  return Math.max(1, Math.ceil(total / BATTLE_VALUE_PER_SCALE));
}
