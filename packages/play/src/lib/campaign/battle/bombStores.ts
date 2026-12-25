/**
 * Bombs, pods and missiles for the bomb points of a campaign's aircraft. They
 * lie in the stores as loose rounds of the catalog ammunition that `LOADS`
 * names, ordered and sold like any other. A launch tells each aircraft what the
 * stores hold, the battle shares that out (`aerospace/bombs.ts`), and its
 * settlement takes out what was not brought back. MekHQ e7adc2c6f does the same
 * with its warehouse (unit/BombRearmer.java, unit/BombUnloader.java).
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IPartsInventory } from '@/types/campaign/PartsInventory';
import type { IUnitCombatDelta } from '@/types/combat/CombatOutcome';
import type { IBombLoad } from '@/types/gameplay';

import { GameSide } from '@/types/gameplay';
import {
  bombCount,
  bombLoad,
  bombsOf,
  LOAD_TYPES,
  LOADS,
  type LoadType,
} from '@/utils/gameplay/aerospace/bombs';

import { looseRoundsId } from '../partIdentity';
import { consumeRequiredParts, countParts } from '../partsInventory';

/** The stores' name of a bomb or pod. */
export const bombPartId = (type: LoadType): string =>
  looseRoundsId(LOADS[type].weaponId);

/** Bombs the company's aircraft took into these battles and did not bring back. */
function usedIn(deltas: readonly IUnitCombatDelta[]): IBombLoad {
  const own = deltas.filter(({ side }) => side === GameSide.Player);
  return bombLoad((type) =>
    own.reduce((sum, { bombsUsed }) => sum + bombsOf(bombsUsed, type), 0),
  );
}

/** The stores less the bombs of a finished battle, never below none. */
export function withoutUsedBombs(
  inventory: IPartsInventory | undefined,
  deltas: readonly IUnitCombatDelta[],
): IPartsInventory | undefined {
  const used = usedIn(deltas);
  if (bombCount(used) === 0) return inventory;
  return consumeRequiredParts(
    inventory,
    LOAD_TYPES.map((type) => ({
      partId: bombPartId(type),
      partName: LOADS[type].weaponName,
      quantity: bombsOf(used, type),
      matched: false,
    })),
  );
}

/**
 * Bombs a battle that starts now finds in the stores, less those of battles
 * that are fought but not settled. Undefined with none.
 */
export function storedBombs({
  partsInventory,
  pendingBattleOutcomes = [],
}: Pick<ICampaign, 'partsInventory' | 'pendingBattleOutcomes'>):
  | IBombLoad
  | undefined {
  const counts = countParts(
    withoutUsedBombs(
      partsInventory,
      pendingBattleOutcomes.flatMap(({ unitDeltas }) => unitDeltas),
    ),
  );
  const bombs = bombLoad((type) => counts.get(bombPartId(type)) ?? 0);
  return bombCount(bombs) > 0 ? bombs : undefined;
}
