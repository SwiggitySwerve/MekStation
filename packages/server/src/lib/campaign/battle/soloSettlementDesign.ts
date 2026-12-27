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

function boundAssignment(
  db: Database.Database,
  campaignId: string,
  body: SerializedCampaignBody,
  unitId: string,
) {
  const unit = body.rosterProjection?.units.find((u) => u.unitId === unitId);
  const assigned = unit && readAssignedDesign(campaignId, unit, db);
  if (assigned?.kind !== 'bound')
    throw new Error('Missing assigned campaign construction');
  return assigned;
}

/** Settlement requires the unit's bound construction even if a library revision survives. */
export function soloSettlementDesignDigest(
  db: Database.Database,
  campaignId: string,
  body: SerializedCampaignBody,
  unitId: string,
): string {
  return boundAssignment(db, campaignId, body, unitId).digest;
}

/** That construction's digest and, when it is known, what it costs new. */
export function soloSettlementDesign(
  db: Database.Database,
  campaignId: string,
  body: SerializedCampaignBody,
  unitId: string,
): { readonly digest: string; readonly newPrice: IUnitNewPrice | undefined } {
  const { digest, design } = boundAssignment(db, campaignId, body, unitId);
  return { digest, newPrice: unitNewPrice(design) };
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
