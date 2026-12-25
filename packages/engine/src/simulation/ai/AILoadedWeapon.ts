import type { IAmmoSlotState } from '@/types/gameplay';

import { AMMO_FEED_ORDER_PREFIX } from '@/utils/gameplay/ammoFeedOrder';
import {
  atmRound,
  binsFor,
  findAvailableAmmoBin,
  roundsInBin,
} from '@/utils/gameplay/ammoTracking/state';
import {
  hasAmmoForAttack,
  selectedAmmoWeaponType,
} from '@/utils/gameplay/ammoTracking/weapons';
import { atmLoad } from '@/utils/gameplay/clusterWeapons/atmRounds';
import { loadedWeapon } from '@/utils/gameplay/mmlRounds';

import type { IAIUnitState, IWeapon } from './types';

import { MML_LRM_MODE_ID, selectAmmoMode } from './AIWeaponModeSelector';

type Loader = Pick<IAIUnitState, 'ammoState' | 'estimatedShotContext'>;

/**
 * The rounds of an ATM, best first, at a distance (MegaMek 48fcb2f64a1b
 * Princess FireControl.java:3885-3934). Extended-Range ones count on past 15
 * hexes and are taken for their better odds past 10.
 */
function atmRoundsAt(distance: number): readonly ('he' | 'er' | 'standard')[] {
  if (distance > 10) return ['er', 'standard', 'he'];
  if (distance > 6) return ['standard', 'er', 'he'];
  if (distance === 4 || distance === 5) return ['standard', 'he', 'er'];
  return ['he', 'standard', 'er'];
}

/**
 * The bin the computer fires an ATM from at `distance`; the next one for any
 * other weapon and for a launcher whose Static Ammo Feed keeps its round.
 */
function chosenBin(
  { ammoState = {}, estimatedShotContext }: Loader,
  weapon: IWeapon,
  distance: number,
): IAmmoSlotState | null {
  const next = findAvailableAmmoBin(ammoState, weapon.name, weapon.id);
  if (
    !next ||
    !/atm/i.test(next.weaponType) ||
    estimatedShotContext?.unit?.weaponQuirks?.[weapon.id]?.includes(
      'static_feed',
    )
  )
    return next;
  const bins = binsFor(ammoState, weapon.name, weapon.id).filter(
    (bin) => roundsInBin(bin, weapon.name) > 0,
  );
  for (const round of atmRoundsAt(distance)) {
    const bin = bins.find((held) => (atmRound(held) ?? 'standard') === round);
    if (bin) return bin;
  }
  return next;
}

/** The orders that load `weapons` as `weaponAsFiredAt` counted on. */
export function ammoFeedsAt(
  attacker: Loader,
  weapons: readonly IWeapon[],
  distance: number,
): readonly string[] {
  return weapons.flatMap((weapon) => {
    const bin = chosenBin(attacker, weapon, distance);
    const next = findAvailableAmmoBin(
      attacker.ammoState ?? {},
      weapon.name,
      weapon.id,
    );
    return !bin || bin === next
      ? []
      : [`${AMMO_FEED_ORDER_PREFIX}${weapon.id}:${bin.binId}`];
  });
}

/**
 * The weapon with the ammunition the computer fires it with at `distance`: a
 * multi-missile launcher past five hexes has the reach, brackets and damage of
 * its long-range missiles while it has any (MegaMek 48fcb2f64a1b Princess
 * FireControl.java:3812-3852), and an ATM those of the round chosen for the
 * distance. Any other weapon is returned as it is.
 */
export function weaponAsFiredAt(
  attacker: Loader,
  weapon: IWeapon,
  distance: number,
): IWeapon {
  const { firingModes } = weapon;
  const atm = atmLoad(
    weapon,
    attacker.ammoState,
    chosenBin(attacker, weapon, distance),
  );
  if (atm)
    // A weapon already loaded keeps the damage worked out for its target.
    return weapon.longRange === atm.longRange
      ? weapon
      : { ...weapon, ...atm, extremeRange: undefined };
  if (firingModes?.kind !== 'ammo-mode') return weapon;
  const mode = selectAmmoMode(firingModes.modes, {
    distance,
    hasRounds: (candidate) =>
      hasAmmoForAttack(
        attacker.ammoState,
        weapon,
        selectedAmmoWeaponType(weapon, candidate),
      ),
  });
  if (mode.id !== MML_LRM_MODE_ID) return weapon;
  const loaded = loadedWeapon(weapon, MML_LRM_MODE_ID, attacker.ammoState);
  // A weapon already loaded keeps the damage worked out for its target.
  return loaded.longRange === weapon.longRange
    ? weapon
    : { ...loaded, ammoWeaponType: weapon.ammoWeaponType, firingModes };
}

/** The longest reach among the weapons that still work; 0 without any. */
export function longestWeaponRange(
  attacker: Pick<IAIUnitState, 'ammoState' | 'weapons'>,
): number {
  let maxRange = 0;
  for (const weapon of attacker.weapons) {
    if (weapon.destroyed) continue;
    const range = maximumWeaponRange(attacker, weapon);
    if (range > maxRange) maxRange = range;
  }
  return maxRange;
}

/** How far the weapon reaches with the ammunition it has. */
export function maximumWeaponRange(attacker: Loader, weapon: IWeapon): number {
  const { extremeRange, longRange } = weaponAsFiredAt(
    attacker,
    weapon,
    Infinity,
  );
  return extremeRange ?? longRange;
}
