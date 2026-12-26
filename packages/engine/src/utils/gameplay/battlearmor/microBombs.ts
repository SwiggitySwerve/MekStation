/**
 * The bomb rack of battle armor (MegaMek 48fcb2f64a1b): a squad in flight
 * drops one bomb on its own hex, the whole squad one in a battle. One owner for
 * what the rack is and when it works; `bombAttack.ts` lets the bomb fall.
 */
import type { IHexCoordinate, IUnitGameState } from '@/types/gameplay';

import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';

import { getTotalAmmo } from '../ammoTracking/state';
import {
  candidateWeaponId,
  type IWeaponIdentityCandidate,
} from '../criticalWeaponManifestStatus';
import { hexEquals } from '../hexMath';
import { squadAltitude } from '../movement/squadFlight';
import { weaponTypeText } from '../weaponTypeText';

const AMMUNITION = 'clbamicrobomb-registry';
const RACK = /microbomb|\bbomb rack \(micro\)/i;

export function isMicroBombRack(
  id: string | null | undefined,
  name?: string | null,
): boolean {
  return RACK.test(weaponTypeText(id ?? '', name ?? undefined));
}

/** Why the rack cannot be fired at a unit (ComputeToHitIsImpossible.java:1444). */
export function microBombTargetBlockedReason(
  weapon: IWeaponIdentityCandidate,
): string | undefined {
  return isMicroBombRack(
    candidateWeaponId(weapon),
    weapon.name ?? weapon.weaponName,
  )
    ? 'The bomb rack is only dropped on the hex below the squad'
    : undefined;
}

/**
 * Why no bomb can fall on this hex: the squad flies, at altitude 1, and bombs
 * its own hex (ComputeToHitIsImpossible.java:1440-1450, ComputeToHit.java:
 * 1482-1487).
 */
export function microBombBlockedReason(
  unit: Pick<IUnitGameState, 'combatState' | 'position'>,
  hex: IHexCoordinate,
): string | undefined {
  if (squadAltitude(unit) !== 1) return 'It drops its bomb only in flight';
  return hexEquals(unit.position, hex)
    ? undefined
    : 'It drops its bomb only on its own hex';
}

/** Whether the unit can bomb this hex and has a bomb left. */
export function mayDropMicroBomb(
  unit: IUnitGameState | undefined,
  weapons: readonly { readonly id: string; readonly name: string }[],
  hex: IHexCoordinate,
): boolean {
  return (
    unit !== undefined &&
    microBombBlockedReason(unit, hex) === undefined &&
    weapons.some(
      ({ id, name }) =>
        isMicroBombRack(id, name) &&
        getTotalAmmo(usableAmmo(unit) ?? {}, AMMUNITION, id) > 0,
    )
  );
}
