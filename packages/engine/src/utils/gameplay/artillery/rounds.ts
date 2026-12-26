/**
 * Which round an artillery bin holds. The order names the round it fires, and
 * the gun draws from no other bin. Rules: RULES.md. MegaMek 48fcb2f64a1b.
 */
import type { ArtilleryRound, IAmmoSlotState } from '@/types/gameplay';

import { ARTILLERY_ROUNDS } from '@/types/gameplay/GameSessionHexAttackEvents';

import {
  shellOfShot,
  type IArtilleryWeapon,
  type IShell,
} from './artilleryWeapons';

type Bins = Record<string, IAmmoSlotState>;
type Bin = Pick<IAmmoSlotState, 'binId'>;

/** What an order says about its rounds: neither is the standard shell. */
interface IRoundChoice {
  readonly homing?: boolean;
  readonly round?: ArtilleryRound;
}

const SPECIAL = new RegExp(
  `(?:^|-)(${ARTILLERY_ROUNDS.join('|')})-(?:long-tom|sniper|thumper)-ammo|arrow-iv-(smoke)-ammo`,
);

/** The special round of a bin by its name, `fascam-sniper-ammo` or `arrow-iv-smoke-ammo`; none for any other. */
function specialRound({ binId }: Bin): ArtilleryRound | undefined {
  const [, tube, missile] = SPECIAL.exec(binId) ?? [];
  return (tube ?? missile) as ArtilleryRound | undefined;
}

/**
 * By the bin's name: `isarrowivhomingammo-registry`,
 * `clarrowivhomingammo-registry`, `copperhead-sniper-ammo`.
 */
function isHomingBin({ binId }: Bin): boolean {
  return /arrow-?iv-?homing|copperhead/i.test(binId);
}

/**
 * Cluster missiles of an Arrow IV, `isarrowivclusterammo-registry`. They have
 * the damage and blast of the standard missile, so an order for standard rounds
 * draws them too; the shot then says what it fired.
 */
export const isArrowClusterBin = ({ binId }: Bin): boolean =>
  /arrow-?iv-?cluster/i.test(binId);

/** Whether only an order that names its round draws from the bin. */
export const isNamedRound = (bin: Bin): boolean =>
  isHomingBin(bin) || specialRound(bin) !== undefined;

/** Whether the unit has homing rounds left to choose. */
export function hasHomingRounds(bins: Readonly<Bins> | undefined): boolean {
  return Object.values(bins ?? {}).some(
    (bin) => isHomingBin(bin) && bin.remainingRounds > 0,
  );
}

/** The special rounds the unit has left to choose, each once. */
export function specialRoundsAboard(
  bins: Readonly<Bins> | undefined,
): readonly ArtilleryRound[] {
  const aboard = new Set(
    Object.values(bins ?? {})
      .filter(({ remainingRounds }) => remainingRounds > 0)
      .map(specialRound),
  );
  return ARTILLERY_ROUNDS.filter((round) => aboard.has(round));
}

/** The bins a shot may draw from: those of the round it names, or all others. */
export function binsForShot(
  bins: Bins,
  { homing, round }: IRoundChoice = {},
): Bins {
  return Object.fromEntries(
    Object.entries(bins).filter(
      ([, bin]) =>
        isHomingBin(bin) === !!homing &&
        (specialRound(bin) === round ||
          (round === 'cluster' && isArrowClusterBin(bin))),
    ),
  );
}

/** Mines and smoke do no damage and clear no mines. */
export const isHarmless = (round: ArtilleryRound): boolean =>
  round === 'fascam' || round === 'smoke';

/** A tube's cluster round has a smaller charge (AreaEffectHelper.java:885-897). */
const CLUSTER_LOSS = 5;
const THUMPER_CLUSTER: IShell = { damage: 10, falloff: 9, column: 10 };

/** Dice, not points, for the Long Tom, Sniper and Thumper (AreaEffectHelper.java:899-920). */
function flechetteShell(standard: number): IShell {
  if (standard >= 25) return { damage: 4, falloff: 2, column: 10 };
  return { damage: standard >= 20 ? 2 : 1, falloff: 1, column: 10 };
}

/** The damage of a special round where it lands; dice for a flechette round. */
export function roundDamage(round: ArtilleryRound, shell: number): number {
  if (isHarmless(round)) return 0;
  return round === 'cluster'
    ? shell - CLUSTER_LOSS
    : flechetteShell(shell).damage;
}

/** The blast of a shot that was fired with this damage and round. */
export function blastOfShot(
  weapon: IArtilleryWeapon,
  damage: number,
  round?: ArtilleryRound,
): IShell {
  if (round === 'flechette') return flechetteShell(weapon.damage);
  if (round !== 'cluster') return shellOfShot(weapon, damage);
  return damage === THUMPER_CLUSTER.damage
    ? THUMPER_CLUSTER
    : { damage, falloff: weapon.falloff };
}
