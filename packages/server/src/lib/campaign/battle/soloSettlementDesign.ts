import type Database from 'better-sqlite3';

import type { SalvageNewPrices } from '@/lib/campaign/salvage/salvageEngine';
import type { SerializedCampaignBody } from '@/types/campaign/SerializedCampaign';
import type { IUnitNewPrice } from '@/types/campaign/UnitCombatState';
import type { IUnitCombatDelta } from '@/types/combat/CombatOutcome';
import type { IGameUnit } from '@/types/gameplay/GameSessionUnitTypes';

import { unitNewPrice } from '@/lib/campaign/maxState/unitNewPrice';
import { wreckName } from '@/lib/campaign/salvage/wreckDesigns';
import { readAssignedDesign } from '@/services/campaignPersistence/readAssignedDesign';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

function assignedToUnit(
  db: Database.Database,
  campaignId: string,
  body: SerializedCampaignBody,
  unitId: string,
) {
  const unit = body.rosterProjection?.units.find((u) => u.unitId === unitId);
  return unit && readAssignedDesign(campaignId, unit, db);
}

/** Settlement requires the unit's bound construction even if a library revision survives. */
export function soloSettlementDesignDigest(
  db: Database.Database,
  campaignId: string,
  body: SerializedCampaignBody,
  unitId: string,
): string {
  const assigned = assignedToUnit(db, campaignId, body, unitId);
  if (assigned?.kind !== 'bound')
    throw new Error('Missing assigned campaign construction');
  return assigned.digest;
}

/** What the unit's assigned construction costs new, when that is known. */
export function soloSettlementNewPrice(
  db: Database.Database,
  campaignId: string,
  body: SerializedCampaignBody,
  unitId: string,
): IUnitNewPrice | undefined {
  const assigned = assignedToUnit(db, campaignId, body, unitId);
  return assigned?.kind === 'bound' ? unitNewPrice(assigned.design) : undefined;
}

/**
 * What the opponents' designs cost new, by design reference: the saved design
 * the battle recorded, else the catalog design. One that cannot be read or
 * priced is left out.
 */
export function readOpponentNewPrices(
  units: readonly IGameUnit[],
  deltas: readonly IUnitCombatDelta[],
): SalvageNewPrices {
  const catalog = getNodeCanonicalUnitService();
  const prices: Record<string, IUnitNewPrice> = {};
  for (const { side, unitId, unitRef } of deltas) {
    if (side !== GameSide.Opponent || !unitRef) continue;
    const price = unitNewPrice(
      units.find((u) => u.id === unitId)?.customUnitDefinition ??
        catalog.getByIdSync(unitRef),
    );
    if (price) prices[unitRef] = price;
  }
  return prices;
}

/** The names of the opponents' catalog designs, by design reference. */
export function readOpponentNames(
  deltas: readonly IUnitCombatDelta[],
): Readonly<Record<string, string>> {
  const catalog = getNodeCanonicalUnitService();
  return Object.fromEntries(
    deltas.flatMap(({ side, unitRef }) => {
      const design =
        side === GameSide.Opponent && unitRef && catalog.getByIdSync(unitRef);
      return design ? [[unitRef, wreckName(design)]] : [];
    }),
  );
}
