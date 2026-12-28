import type { IUnitGameState } from '@/types/gameplay';

import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';

import type { CriticalSlotManifest } from './criticalHitResolution/types';

import { buildDefaultCriticalSlotManifest } from './criticalHitResolution/manifest';
import { markSwitchedGear } from './gameState/switchedEquipmentState';

/**
 * The damage a gun does to its own unit when a critical destroys it, or 0 for
 * one that does not explode (MegaMek 48fcb2f64a1b GaussWeapon.java:59,
 * ISGaussRifle.java:89, ISHGaussRifle.java:93, ISImpHGaussRifle.java:90,
 * ISLGaussRifle.java:88, ISMagshotGaussRifle.java:77, CLAPGaussRifle.java:78,
 * CLHAG20.java:76, CLImprovedHeavyLaserLarge.java:79, Medium and Small beside
 * it, ISRISCHyperLaser.java:90, TSEMPWeapon.java:71, ISMekTaser.java:86).
 * A loaded anti-personnel pod does too (TWRulesExplosions.java:189-194,
 * BPodWeapon.java:84, MPodWeapon.java:78); no order here fires one.
 * Guns that explode only in some state are `explosionDamageNow`'s.
 */
export function weaponExplosionDamage(weaponName: string): number {
  const hag = /^HAG\/(\d+)/i.exec(weaponName);
  if (hag) return Number(hag[1]) / 2;
  if (/^B-Pod/i.test(weaponName)) return 2;
  if (/^M-Pod/i.test(weaponName)) return 5;
  if (/tsemp|risc hyper laser/i.test(weaponName)) return 10;
  if (/mech taser/i.test(weaponName)) return 6;
  if (/improved heavy .*laser/i.test(weaponName)) {
    if (/large/i.test(weaponName)) return 8;
    return /medium/i.test(weaponName) ? 5 : 3;
  }
  if (/magshot|^AP Gauss/i.test(weaponName)) return 3;
  // A Gatling autocannon explodes for its own damage (ISGAC4.java and its
  // siblings), the Rail Gun for 20 (ISRailGun.java).
  const gatling = /^(?:IS)?GAC\/(\d+)/i.exec(weaponName);
  if (gatling) return Number(gatling[1]) * 2;
  if (/rail ?gun/i.test(weaponName)) return 20;
  if (!/gauss/i.test(weaponName)) return 0;
  if (/improved heavy/i.test(weaponName)) return 30;
  if (/heavy/i.test(weaponName)) return 25;
  return /light/i.test(weaponName) ? 16 : 20;
}

/** By its name or that of its critical slots, `ISRotaryAC5`. */
const ROTARY = /rotary/i;

export function isHyperVelocityAutocannon(name: string): boolean {
  return /hyper[\s-]?velocity|hvac/i.test(name);
}

/**
 * The damage the gun would do now, by the state it is in: a Rotary autocannon
 * explodes only while it is jammed, a Hyper-Velocity one only while the unit
 * has a round for one (EquipmentType.java:470-501). A Clan Rotary has no
 * explosion damage to do (CLRAC5.java, RACWeapon.java:72).
 */
export function explosionDamageNow(
  weaponId: string,
  name: string,
  unit: Pick<IUnitGameState, 'ammoState' | 'jammedWeapons'>,
): number {
  const size = Number(/(\d+)\D*$/.exec(name)?.[1] ?? 0);
  if (isHyperVelocityAutocannon(name)) {
    return Object.values(usableAmmo(unit) ?? {}).some(
      ({ remainingRounds, weaponType }) =>
        remainingRounds > 0 && isHyperVelocityAutocannon(weaponType),
    )
      ? size
      : 0;
  }
  if (ROTARY.test(name)) {
    const clan = /^cl|\(clan\)/i.test(name);
    return !clan && unit.jammedWeapons?.includes(weaponId) ? size : 0;
  }
  return weaponExplosionDamage(name);
}

/**
 * The unit's critical slots as a critical hit finds them: a gun that explodes
 * only at times is marked while it would. `manifest` stands in for the unit's
 * own where the slots are kept beside it.
 */
export function criticalSlotsNow(
  unit: IUnitGameState,
  manifest: CriticalSlotManifest = unit.criticalSlotManifest ??
    buildDefaultCriticalSlotManifest(),
): CriticalSlotManifest {
  // A manifest kept beside the unit lacks its switched gear's charges.
  const marked =
    markSwitchedGear({ ...unit, criticalSlotManifest: manifest })
      .criticalSlotManifest ?? manifest;
  return Object.fromEntries(
    Object.entries(marked).map(([location, slots]) => [
      location,
      slots.map((slot) => {
        const { componentName, componentType, weaponId } = slot;
        if (
          componentType !== 'weapon' ||
          !weaponId ||
          !(
            isHyperVelocityAutocannon(componentName) ||
            ROTARY.test(componentName)
          )
        ) {
          return slot;
        }
        const { explosionDamage: _, ...rest } = slot;
        const damage = explosionDamageNow(weaponId, componentName, unit);
        return damage > 0 ? { ...rest, explosionDamage: damage } : rest;
      }),
    ]),
  );
}
