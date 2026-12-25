/**
 * Ammo Construction Types
 *
 * Single source-of-truth for the ammo-bin construction shape used by
 * `IGameUnit.ammoConstruction` (session-start bin seeding) and the
 * `ammoTracking` utility module (consumption / explosion logic).
 */

/**
 * What a bin's rounds are made to do. Those of `plainRoundNote`
 * (`utils/equipment/roundBattleNote.ts`) still resolve as the standard round.
 */
export type AmmoMunition =
  | 'anti-armor'
  | 'armor-piercing'
  | 'artemis-capable'
  | 'artemis-v-capable'
  | 'fragmentation'
  | 'inferno'
  | 'narc-capable'
  | 'precision'
  | 'semi-guided'
  | 'swarm'
  | 'tandem-charge'
  | 'thunder';

/**
 * Construction data for initializing a single ammo bin at session start.
 * One entry per ton of ammo carried; producers (catalog/MTF importers,
 * `InteractiveSession`) populate this from canonical equipment data.
 */
export interface IAmmoConstructionData {
  /** Unique bin identifier */
  readonly binId: string;
  /** Weapon type this ammo feeds (e.g., 'AC/10', 'SRM 6', 'LRM 20') */
  readonly weaponType: string;
  /** Location of the ammo bin */
  readonly location: string;
  /** Maximum rounds per bin */
  readonly maxRounds: number;
  /** Damage per round for explosion calculation */
  readonly damagePerRound: number;
  /** Whether this ammo is explosive */
  readonly isExplosive: boolean;
  /** The one-shot weapon this round belongs to. No other weapon can use it. */
  readonly weaponId?: string;
  /** What its rounds are made to do. Absent on ordinary ones. */
  readonly munition?: AmmoMunition;
}

/**
 * Only physical bins have capacity. Mount totals can count the same rounds
 * more than once when launchers share a supply.
 */
export function ammoCapacityByBin(
  bins: readonly IAmmoConstructionData[] = [],
): Record<string, number> | null {
  const capacity: Record<string, number> = {};
  for (const { binId, maxRounds } of bins) {
    if (
      !binId ||
      binId === '__proto__' ||
      Object.hasOwn(capacity, binId) ||
      !Number.isSafeInteger(maxRounds) ||
      maxRounds < 0
    )
      return null;
    capacity[binId] = maxRounds;
  }
  return capacity;
}
