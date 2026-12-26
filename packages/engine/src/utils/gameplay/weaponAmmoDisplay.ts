/**
 * Live per-weapon ammo counters for display surfaces.
 *
 * The store's `unitWeapons` display map is derived ONCE at session adoption
 * (`deriveSupplementalDisplayData`), so it deliberately omits ammo counters:
 * ammo is consumed turn-by-turn and an adoption-time snapshot would go
 * stale. This helper merges the LIVE unit state's ammo into those static
 * weapon rows at the render boundary, so `WeaponRow`'s existing
 * `N/M rds` display (and the inspector's out-of-ammo signal) track play.
 *
 * Matching mirrors the canonical ammo-tracking rules
 * (`normalizeAmmoWeaponType` — the same normalization `consumeAmmo` /
 * `findAvailableAmmoBin` use), so the counter agrees with what the engine
 * will actually let the weapon fire. Energy weapons have no matching bins
 * and keep `ammoRemaining === undefined`, which renders no counter.
 */

import type { IUnitGameState, IWeaponStatus } from '@/types/gameplay';

import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';

import { isEnergyWeapon } from './ammoTracking';
import { binsFeedingWeapon, roundsInBin } from './ammoTracking/state';
import { isSelfSuppliedArm } from './infantry/ranged';
import { loadedStatus } from './mmlRounds';

/** The two live ammo sources a unit state may carry. */
type LiveAmmoSource = Pick<
  IUnitGameState,
  'ammo' | 'ammoState' | 'unitType' | 'combatState'
>;

/**
 * Merge live ammo counters into static display weapon rows, each with the
 * range and damage of the round it is loaded with.
 *
 * - Bin state present (`ammoState`): `ammoRemaining` = Σ remainingRounds,
 *   `ammoMax` = Σ maxRounds across the bins feeding that weapon. Ammo-fed
 *   weapons without a matching bin show zero; energy rows stay unchanged.
 * - No bins but the legacy per-weapon `ammo` record has an entry: use it
 *   as `ammoRemaining` with no `ammoMax` (WeaponRow falls back to the
 *   flat `N rds` line).
 * - An empty bin state without a legacy entry shows zero for ammo-fed
 *   weapons. No live source at all leaves rows unchanged.
 *
 * Pure and allocation-light — safe to call per render at the record-sheet
 * / inspector boundary.
 */
export function mergeLiveAmmoIntoWeaponStatuses(
  weapons: readonly IWeaponStatus[],
  unitState: LiveAmmoSource | null | undefined,
): readonly IWeaponStatus[] {
  if (!unitState || weapons.length === 0) return weapons;
  const ammoState = usableAmmo(unitState);
  const hasBins = ammoState !== undefined && Object.keys(ammoState).length > 0;
  const legacyAmmo = unitState.ammo;

  return weapons.map((status) => {
    const weapon = loadedStatus(status, ammoState);
    const personal = isSelfSuppliedArm(unitState, weapon);
    if (hasBins) {
      const bins = binsFeedingWeapon(ammoState, weapon);
      if (bins.length === 0) {
        return personal || isEnergyWeapon(weapon.name)
          ? weapon
          : { ...weapon, ammoRemaining: 0, ammoMax: 0 };
      }
      return {
        ...weapon,
        ammoRemaining: bins.reduce(
          (sum, bin) => sum + roundsInBin(bin, weapon.name),
          0,
        ),
        ammoMax: bins.reduce(
          (sum, bin) =>
            sum +
            roundsInBin(
              { ...bin, remainingRounds: bin.maxRounds, dump: undefined },
              weapon.name,
            ),
          0,
        ),
      };
    }
    const legacy = legacyAmmo?.[weapon.id];
    if (typeof legacy === 'number') return { ...weapon, ammoRemaining: legacy };
    return ammoState !== undefined && !personal && !isEnergyWeapon(weapon.name)
      ? { ...weapon, ammoRemaining: 0, ammoMax: 0 }
      : weapon;
  });
}
