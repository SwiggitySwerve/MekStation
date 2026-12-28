/**
 * Which weapons are artillery and what their shells do. Rules: RULES.md.
 * MegaMek 48fcb2f64a1b.
 */
import type { IUnitGameState } from '@/types/gameplay';

import { getSurvivingTroopers } from '../battlearmor/state';
import { weaponTypeText } from '../weaponTypeText';

/**
 * A piece fires at a hex, 7 to 17 hexes away directly and by map sheet beyond.
 * A cannon has ordinary ranges and the blast. A cruise missile only flies far.
 */
type ArtilleryKind = 'piece' | 'cannon' | 'cruise';

export interface IArtilleryWeapon {
  readonly kind: ArtilleryKind;
  /** Damage in the hex the shell lands in. */
  readonly damage: number;
  /** Damage lost with each ring of hexes and each level upward. */
  readonly falloff: number;
  /** Battle armor: damage and falloff are for one trooper. */
  readonly perTrooper?: true;
  /** Longest indirect range in map sheets of 17 hexes; 0 for a cannon. */
  readonly mapSheets: number;
}

/** What a blast is: its middle, and what it loses with distance. */
export interface IShell {
  readonly damage: number;
  readonly falloff: number;
  /** Lost with each level upward when that differs from the rings. */
  readonly column?: number;
}

const FALLOFF = 10;
/** AreaEffectHelper.java:833-836. */
const CRUISE_FALLOFF = 25;
/** For each trooper (AreaEffectHelper.java:839-845). */
const SQUAD_TUBE_FALLOFF = 2;
const SQUAD_TUBE = /^(tube artillery \(ba\)|isbatubeartillery)$/;

/**
 * By weapon name, first match wins. Damage is the class's `rackSize` and the
 * range its `longRange`, under `common/weapons/artillery/`.
 */
const WEAPONS: ReadonlyArray<
  readonly [RegExp, ArtilleryKind, damage: number, mapSheets: number]
> = [
  // ISBATubeArtillery.java:64-68.
  [SQUAD_TUBE, 'piece', 3, 2],
  [/^long[ -]?tom[ -]cannon$/, 'cannon', 20, 0],
  [/^sniper[ -]cannon$/, 'cannon', 10, 0],
  [/^thumper[ -]cannon$/, 'cannon', 5, 0],
  [/^(primitive prototype )?long[ -]?tom( artillery)?$/, 'piece', 25, 30],
  [/^sniper( artillery)?$/, 'piece', 20, 18],
  // The battery off the map is a Thumper (`artillerySupport.ts`).
  [/^(thumper( artillery)?|artillery support)$/, 'piece', 15, 21],
  // CLArrowIV.java:62, ISArrowIV.java:58.
  [/^(clan arrow iv.*|arrow iv.*\(clan\))$/, 'piece', 20, 9],
  [/^(prototype )?arrow iv( launcher| system| missile)?$/, 'piece', 20, 8],
  [/^cruise ?missile[ /-]?50$/, 'cruise', 50, 50],
  [/^cruise ?missile[ /-]?70$/, 'cruise', 70, 90],
  [/^cruise ?missile[ /-]?90$/, 'cruise', 90, 120],
  [/^cruise ?missile[ /-]?120$/, 'cruise', 120, 150],
];

const known = new Map<string, IArtilleryWeapon | null>();

/** The artillery weapon a mount is, or undefined for any other gun. */
export function artilleryWeapon(
  weaponId: string,
  weaponName: string | undefined,
): IArtilleryWeapon | undefined {
  const text = weaponTypeText(weaponId, weaponName).toLowerCase().trim();
  const cached = known.get(text);
  if (cached !== undefined) return cached ?? undefined;
  const row = WEAPONS.find(([pattern]) => pattern.test(text));
  const perTrooper = row?.[0] === SQUAD_TUBE;
  const weapon = row
    ? {
        kind: row[1],
        damage: row[2],
        falloff: perTrooper
          ? SQUAD_TUBE_FALLOFF
          : row[1] === 'cruise'
            ? CRUISE_FALLOFF
            : FALLOFF,
        mapSheets: row[3],
        ...(perTrooper && { perTrooper }),
      }
    : null;
  known.set(text, weapon);
  return weapon ?? undefined;
}

/**
 * How a screen says the range of a piece or a cruise missile: their catalog
 * ranges count map sheets, never hexes (ISArrowIV.java:56-59, LongTom.java:63-66).
 * Undefined for a weapon with ranges in hexes, a cannon among them.
 */
export function mapSheetRangeText(
  weaponId: string,
  weaponName: string | undefined,
): string | undefined {
  const mapSheets = artilleryWeapon(weaponId, weaponName)?.mapSheets;
  return mapSheets ? `${mapSheets} map sheets` : undefined;
}

/** The damage of a shot now: a squad fires one shell with all its tubes. */
export function shotDamage(
  shell: IArtilleryWeapon,
  unit: IUnitGameState,
): number {
  if (!shell.perTrooper || unit.combatState?.kind !== 'squad')
    return shell.damage;
  return shell.damage * getSurvivingTroopers(unit.combatState.state);
}

/** The shell of a shot fired with this damage. */
export function shellOfShot(
  shell: IArtilleryWeapon,
  damage: number,
): IArtilleryWeapon {
  return { ...shell, damage, falloff: (shell.falloff * damage) / shell.damage };
}

/** Rings of hexes around the impact that take damage (AreaEffectHelper.java:785). */
export function blastRadius({
  damage,
  falloff,
}: Pick<IArtilleryWeapon, 'damage' | 'falloff'>): number {
  return Math.ceil(damage / falloff) - 1;
}

/**
 * Why artillery may not be declared against a unit: it fires at hexes
 * (ComputeToHitIsImpossible.java:1113-1119). MegaMek lets a cannon name a unit
 * as well; here the player picks the unit's hex.
 */
export function artilleryAsGunBlockedReason(
  weaponId: string,
  weaponName: string,
): string | undefined {
  return artilleryWeapon(weaponId, weaponName)
    ? `${weaponName} is artillery and shoots at a hex`
    : undefined;
}
