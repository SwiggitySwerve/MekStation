import type { IAmmoSlotState } from '@/types/gameplay';

import { AMMO_FEED_ORDER_PREFIX } from '@/utils/gameplay/ammoFeedOrder';
import {
  atmRound,
  binsFor,
  isInfernoBin,
  roundsInBin,
} from '@/utils/gameplay/ammoTracking/state';
import {
  hasAmmoForAttack,
  selectedAmmoWeaponType,
} from '@/utils/gameplay/ammoTracking/weapons';
import { atmLoad } from '@/utils/gameplay/clusterWeapons/atmRounds';
import { isFragmentationBin } from '@/utils/gameplay/fragmentation';
import { loadedWeapon } from '@/utils/gameplay/mmlRounds';
import { weaponTypeText } from '@/utils/gameplay/weaponTypeText';

import type { IAIUnitState, IWeapon } from './types';

import { callsForInfernos, isRunningHot } from './AIRoundsByTarget';
import { MML_LRM_MODE_ID, selectAmmoMode } from './AIWeaponModeSelector';

type Loader = Pick<IAIUnitState, 'ammoState' | 'estimatedShotContext'>;

/**
 * The rounds of an ATM, best first, at a distance. The order follows
 * `getAtmAmmo` of MegaMek 48fcb2f64a1b (FireControl.java:3856-3931), which only
 * a test calls there: its bot picks by expected damage, then odds (:2047-2091),
 * and counts every round alike. The table is used here on purpose, because it
 * allows for the 3 points of High-Explosive and the 1 of Extended-Range.
 * Extended-Range rounds count on past 15 hexes and are taken for their better
 * odds past 10.
 */
function atmRoundsAt(distance: number): readonly ('he' | 'er' | 'standard')[] {
  if (distance > 10) return ['er', 'standard', 'he'];
  if (distance > 6) return ['standard', 'er', 'he'];
  if (distance === 4 || distance === 5) return ['standard', 'he', 'er'];
  return ['he', 'standard', 'er'];
}

/** The bins with rounds for the weapon, the next one first. */
function loadedBins(
  { ammoState = {} }: Loader,
  weapon: IWeapon,
): readonly IAmmoSlotState[] {
  return binsFor(ammoState, weapon.name, weapon.id).filter(
    (bin) => roundsInBin(bin, weapon.name) > 0,
  );
}

/** Whether Static Ammo Feed keeps the weapon's kind of round. */
const keepsItsRound = (
  { estimatedShotContext }: Loader,
  { id }: IWeapon,
): boolean =>
  estimatedShotContext?.unit?.weaponQuirks?.[id]?.includes('static_feed') ===
  true;

/**
 * The bin the computer fires an ATM from at `distance`, which is the next one
 * for a launcher whose Static Ammo Feed keeps its round; null for any other
 * weapon. The planner asks this for every weapon at every hex it weighs, so
 * other weapons are turned away before their bins are searched.
 */
function chosenBin(
  attacker: Loader,
  weapon: IWeapon,
  distance: number,
): IAmmoSlotState | null {
  if (!/atm/i.test(weaponTypeText(weapon.id, weapon.name))) return null;
  const bins = loadedBins(attacker, weapon);
  const next = bins[0] ?? null;
  if (keepsItsRound(attacker, weapon)) return next;
  for (const round of atmRoundsAt(distance)) {
    const bin = bins.find((held) => (atmRound(held) ?? 'standard') === round);
    if (bin) return bin;
  }
  return next;
}

/**
 * The bin `weapon` fires at `target` from: an ATM's by distance, Improved
 * Infernos in place of its standard rounds at a hot target (also from
 * `getAtmAmmo`), an SRM launcher's infernos or ordinary missiles by the target,
 * and fragmentation missiles at a platoon and nothing else.
 */
function binAgainst(
  attacker: Loader,
  target: IAIUnitState,
  weapon: IWeapon,
  bins: readonly IAmmoSlotState[],
  distance: number,
): IAmmoSlotState | undefined {
  const atm = chosenBin(attacker, weapon, distance);
  if (!atm) {
    const others = bins.filter((bin) => !isFragmentationBin(bin));
    const infernos = callsForInfernos(target);
    return (
      (target.combatStateKind === 'platoon'
        ? bins.find(isFragmentationBin)
        : undefined) ??
      others.find((bin) => isInfernoBin(bin) === infernos) ??
      others[0]
    );
  }
  return !atmRound(atm) && isRunningHot(target)
    ? (bins.find((bin) => atmRound(bin) === 'iiw') ?? atm)
    : atm;
}

/** The orders that load `weapons` with the rounds the computer fires. */
export function ammoFeedsAt(
  attacker: Loader,
  target: IAIUnitState,
  weapons: readonly IWeapon[],
  distance: number,
): readonly string[] {
  return weapons.flatMap((weapon) => {
    const bins = loadedBins(attacker, weapon);
    if (bins.length < 2 || keepsItsRound(attacker, weapon)) return [];
    const bin = binAgainst(attacker, target, weapon, bins, distance);
    return !bin || bin === bins[0]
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
  const bin = chosenBin(attacker, weapon, distance);
  const atm = bin && atmLoad(weapon, attacker.ammoState, bin);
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
