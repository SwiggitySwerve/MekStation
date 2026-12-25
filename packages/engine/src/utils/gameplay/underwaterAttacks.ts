import type {
  IAttackInvalidPayload,
  IHexCoordinate,
  IHexGrid,
  IUnitGameState,
} from '@/types/gameplay';
import type { IWeapon } from '@/types/gameplay/CombatWeaponTypes';

import { itemAt } from '@/utils/indexed';

import { hexLine } from './hexMath';
import { depthUnderSurface } from './movement/fallDrop';
import { unitSightLevel } from './movement/stacking';
import { unitUsesMekCover } from './terrainCover';
import { isUnitUnderWater, unitWaterDepth } from './unitInWater';
import { waterDepthAtPosition } from './waterDepth';

// Source-pinned subset of MegaMek underwater weapon checks:
// ComputeToHit.java treats torpedoes/SRT/LRT as underwater attacks, while
// ComputeToHitIsImpossible.java rejects torpedoes whose LOS leaves water.
interface IRepresentedWaterWeapon {
  readonly isTorpedo?: boolean;
  readonly underWater?: IWeapon['underWater'];
}

interface IRepresentedWaterAttackInput<
  TWeapon extends IRepresentedWaterWeapon,
> {
  readonly grid: IHexGrid;
  readonly attackerPosition: IHexCoordinate;
  readonly targetPosition: IHexCoordinate;
  /** The unit that fires, when the caller has it. */
  readonly attacker?: IUnitGameState;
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

/** How much of a unit or a hex the water covers. */
type WaterOver = 'covered' | 'partly' | 'dry';

/**
 * Water covers a unit whose top is below the surface: so also a prone 'Mech
 * or a sealed vehicle in depth 1 (LosEffects.java:777-782). A shot under water
 * reaches what stands in it or sails on it, not what hovers over it or stands
 * on ice or a bridge (Compute.java:1391-1465). A hex goes by what would stand
 * in it, but its ice can be broken from below.
 */
export function waterOver(
  grid: IHexGrid,
  position: IHexCoordinate,
  unit: IUnitGameState | undefined,
): WaterOver {
  if (!unit) {
    if (depthUnderSurface(grid, position) > 1) return 'covered';
    return waterDepthAtPosition(grid, position) > 0 ? 'partly' : 'dry';
  }
  if (isUnitUnderWater(grid, unit, position)) return 'covered';
  return unitWaterDepth(grid, unit, position) > 0 ||
    (isNaval(unit) && waterDepthAtPosition(grid, position) > 0)
    ? 'partly'
    : 'dry';
}

const isNaval = (unit: IUnitGameState | undefined): boolean =>
  unit !== undefined && unitSightLevel(unit)?.naval === true;

/** Whether the shot is made under water: a ship has its tubes there. */
const firesBelow = (
  weapon: IRepresentedWaterWeapon,
  attacker: IUnitGameState | undefined,
): boolean =>
  weapon.underWater !== undefined ||
  (isTorpedoWeapon(weapon) && isNaval(attacker));

/**
 * Why water between the two stops the shot, wherever they are
 * (Compute.java:1427-1465).
 */
export function waterShotBlockedReason(
  weapon: IRepresentedWaterWeapon,
  attacker: { readonly unit?: IUnitGameState; readonly over: WaterOver },
  target: { readonly unit?: IUnitGameState; readonly over: WaterOver },
): string | undefined {
  if (!firesBelow(weapon, attacker.unit)) {
    if (target.over === 'covered') return 'Target underwater, but not weapon.';
    return isTorpedoWeapon(weapon)
      ? 'Weapon can only fire underwater.'
      : undefined;
  }
  if (weapon.underWater === 'silent') return 'Weapon cannot fire underwater.';
  if (target.over === 'dry') return 'Weapon underwater, but not target.';
  return weapon.underWater && attacker.over === 'partly' && isNaval(target.unit)
    ? 'Partially submerged mek cannot fire leg weapons at surface naval vessels.'
    : undefined;
}

/**
 * Whether the shot reaches only the legs of its target: one made under water
 * at a 'Mech that stands with its body above it (ComputeTerrainMods.java:253,
 * Mek.java:4785-4789, which forgets the center leg of a tripod).
 */
export const reachesOnlyLegs = (
  grid: IHexGrid,
  weapon: IRepresentedWaterWeapon,
  attacker: IUnitGameState,
  target: IUnitGameState,
): boolean =>
  firesBelow(weapon, attacker) &&
  unitUsesMekCover(target) &&
  waterOver(grid, target.position, target) === 'partly';

function representedTorpedoPathLeavesWater({
  grid,
  attackerPosition,
  targetPosition,
}: Pick<
  IRepresentedWaterAttackInput<IRepresentedWaterWeapon>,
  'grid' | 'attackerPosition' | 'targetPosition'
>): boolean {
  return hexLine(attackerPosition, targetPosition).some(
    (coord) => waterDepthAtPosition(grid, coord) < 1,
  );
}

export function representedWaterAttackInvalidStateForWeapon({
  grid,
  attackerPosition,
  targetPosition,
  attacker,
  target,
  weapon,
}: Omit<IRepresentedWaterAttackInput<IRepresentedWaterWeapon>, 'weapons'> & {
  readonly weapon: IRepresentedWaterWeapon;
}): IRepresentedWaterAttackInvalidState | undefined {
  const details =
    waterShotBlockedReason(
      weapon,
      {
        unit: attacker,
        over: waterOver(grid, attackerPosition, attacker),
      },
      { unit: target, over: waterOver(grid, targetPosition, target) },
    ) ??
    (isTorpedoWeapon(weapon) &&
    representedTorpedoPathLeavesWater({
      grid,
      attackerPosition,
      targetPosition,
    })
      ? 'Torpedo path leaves water.'
      : undefined);
  return details ? { reason: 'InvalidTarget', details } : undefined;
}

export function representedWaterAttackInvalidState<
  TWeapon extends IRepresentedWaterWeapon,
>({
  grid,
  attackerPosition,
  targetPosition,
  attacker,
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
      attacker,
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
