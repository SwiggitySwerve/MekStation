import type {
  IAttackInvalidPayload,
  IHexCoordinate,
  IHexGrid,
  IUnitGameState,
} from '@/types/gameplay';

import { itemAt } from '@/utils/indexed';

import { hexLine } from './hexMath';
import { depthUnderSurface } from './movement/fallDrop';
import { unitSightLevel } from './movement/stacking';
import { waterDepthAtPosition } from './waterDepth';

// Source-pinned subset of MegaMek underwater weapon checks:
// ComputeToHit.java treats torpedoes/SRT/LRT as underwater attacks, while
// ComputeToHitIsImpossible.java rejects torpedoes whose LOS leaves water.
interface IRepresentedWaterWeapon {
  readonly isTorpedo?: boolean;
}

interface IRepresentedWaterAttackInput<
  TWeapon extends IRepresentedWaterWeapon,
> {
  readonly grid: IHexGrid;
  readonly attackerPosition: IHexCoordinate;
  readonly targetPosition: IHexCoordinate;
  /** The unit shot at; undefined for a hex, or a unit nobody can place. */
  readonly target: IUnitGameState | undefined;
  readonly weapons: readonly TWeapon[];
}

export interface IRepresentedWaterAttackInvalidState {
  readonly reason: IAttackInvalidPayload['reason'];
  readonly details: string;
}

/**
 * A torpedo launcher and its size in a weapon name or id, as a pattern source:
 * `LRT 15`, `CLSRT6`, `lrtorpedo-10`. Readers of the missile families add it
 * to theirs.
 */
export const TORPEDO_FAMILY = String.raw`[ls]r(?:t|[\s-]*torpedo)`;

/**
 * The name a torpedo launcher carries, from the name of the missile record it
 * takes its numbers from: `LRM 15 (Clan)` is `LRT 15 (Clan)`.
 */
export function torpedoWeaponName(recordName: string): string {
  return recordName.replace(/\b([LS])RM\b/, '$1RT');
}

/** A torpedo mount as the unit lists it, `lrt-15` or `CLSRT6`, or the id of
 * that mount in a battle, `<unit>-lrt-15-1`. */
const TORPEDO_MOUNT =
  /(?:^|[-_ ]|cl|is)([ls]r)(?:t|torpedo)-?(\d+)(?:-?i?-?os)?(?:-registry)?(?:-\d+)?$/i;

const REGISTRY_TORPEDO = /^(?:is)?([ls]rt)-?(\d+)(?:-?i?-?os)?(?:-registry)?$/i;

/**
 * An Inner Sphere vehicle lists its launchers as `lrt-20-registry` or
 * `issrt2os`, records with the ranges over land, which are none
 * (ISLRT20.java, MegaMek 48fcb2f64a1b). This is the launcher as a 'Mech lists
 * it, `lrt-20` or `srt-2`; any other id is returned as it is.
 */
export function torpedoLauncherId(equipmentId: string): string {
  return equipmentId.replace(
    REGISTRY_TORPEDO,
    (_id, family: string, size: string) => `${family.toLowerCase()}-${size}`,
  );
}

/**
 * What sets a torpedo launcher apart from the missile launcher it otherwise
 * is: it stays in the water and takes only torpedo ammunition (LRTWeapon.java,
 * SRTWeapon.java, MegaMek 48fcb2f64a1b). Empty for any other mount.
 */
export function torpedoMount(
  equipmentId: string,
): { readonly isTorpedo: true; readonly ammoWeaponType: string } | undefined {
  const match = TORPEDO_MOUNT.exec(equipmentId);
  return match
    ? {
        isTorpedo: true,
        ammoWeaponType: `${itemAt(match, 1).toLowerCase()}torpedo-${itemAt(match, 2)}`,
      }
    : undefined;
}

export function isTorpedoWeapon(weapon: IRepresentedWaterWeapon): boolean {
  return weapon.isTorpedo === true;
}

/**
 * Deep water covers whatever stands on the bottom, not what floats, hovers or
 * flies over it (LosEffects.java:777-782).
 */
function isRepresentedUnderwaterTarget(
  grid: IHexGrid,
  position: IHexCoordinate,
  target: IUnitGameState | undefined,
): boolean {
  if (depthUnderSurface(grid, position) <= 1) return false;
  if (!target) return true;
  const sight = unitSightLevel(target);
  return sight !== undefined && sight.heldLevel === undefined;
}

function isRepresentedWaterTarget(
  grid: IHexGrid,
  position: IHexCoordinate,
): boolean {
  return depthUnderSurface(grid, position) > 0;
}

function representedTorpedoPathLeavesWater({
  grid,
  attackerPosition,
  targetPosition,
}: Pick<
  IRepresentedWaterAttackInput<IRepresentedWaterWeapon>,
  'grid' | 'attackerPosition' | 'targetPosition'
>): boolean {
  return (
    depthUnderSurface(grid, attackerPosition) < 1 ||
    hexLine(attackerPosition, targetPosition).some(
      (coord) => waterDepthAtPosition(grid, coord) < 1,
    )
  );
}

export function representedWaterAttackInvalidStateForWeapon({
  grid,
  attackerPosition,
  targetPosition,
  target,
  weapon,
}: Omit<IRepresentedWaterAttackInput<IRepresentedWaterWeapon>, 'weapons'> & {
  readonly weapon: IRepresentedWaterWeapon;
}): IRepresentedWaterAttackInvalidState | undefined {
  const targetIsWater = isRepresentedWaterTarget(grid, targetPosition);
  const targetIsUnderwater = isRepresentedUnderwaterTarget(
    grid,
    targetPosition,
    target,
  );

  if (isTorpedoWeapon(weapon)) {
    if (!targetIsWater) {
      return {
        reason: 'InvalidTarget',
        details: 'Weapon can only fire underwater.',
      };
    }
    if (
      representedTorpedoPathLeavesWater({
        grid,
        attackerPosition,
        targetPosition,
      })
    ) {
      return {
        reason: 'InvalidTarget',
        details: 'Torpedo path leaves water.',
      };
    }
    return undefined;
  }

  if (targetIsUnderwater) {
    return {
      reason: 'InvalidTarget',
      details: 'Target underwater, but not weapon.',
    };
  }

  return undefined;
}

export function representedWaterAttackInvalidState<
  TWeapon extends IRepresentedWaterWeapon,
>({
  grid,
  attackerPosition,
  targetPosition,
  target,
  weapons,
}: IRepresentedWaterAttackInput<TWeapon>):
  | IRepresentedWaterAttackInvalidState
  | undefined {
  if (weapons.length === 0) return undefined;

  let firstInvalid: IRepresentedWaterAttackInvalidState | undefined;
  for (const weapon of weapons) {
    const invalid = representedWaterAttackInvalidStateForWeapon({
      grid,
      attackerPosition,
      targetPosition,
      target,
      weapon,
    });
    if (!invalid) return undefined;
    firstInvalid ??= invalid;
  }

  return firstInvalid;
}

export function weaponPassesRepresentedWaterAttackRules(
  input: Omit<
    IRepresentedWaterAttackInput<IRepresentedWaterWeapon>,
    'weapons'
  > & {
    readonly weapon: IRepresentedWaterWeapon;
  },
): boolean {
  return representedWaterAttackInvalidStateForWeapon(input) === undefined;
}
