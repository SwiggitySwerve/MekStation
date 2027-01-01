/** A star system on the campaign's map, as it is on one day. */
export interface IStarSystem {
  /** Stable kebab-case id (e.g. `'terra'`, `'new-avalon'`). Saved. */
  readonly id: string;
  /** Display name (e.g. `'New Avalon'`). Contracts are saved with it. */
  readonly name: string;
  /**
   * Light-years from Terra: +x is spinward (Davion), +y rimward (Periphery),
   * so that y grows downwards as on a screen.
   */
  readonly position: { readonly x: number; readonly y: number };
  /** The owner's name on that day; several for a disputed system. */
  readonly faction: string;
  /** MegaMek's codes of the owners, e.g. `'FS'`. */
  readonly factionCodes: readonly string[];
  /** The owner's colour, light enough for a dark map. */
  readonly color: string;
  /** The colours of all owners, in the order of `factionCodes`. */
  readonly ownerColors: readonly string[];
  /** Whether a Clan owns it, alone or with others. */
  readonly isClan: boolean;
  /** Whether nobody lives there. */
  readonly isAbandoned: boolean;
  /** Whether an owner rules its realm from here. */
  readonly isCapital: boolean;
  /** The names it has had or will have besides `name`; left out for none. */
  readonly otherNames?: readonly string[];
  /** The people of its main planet. */
  readonly population?: number;
}

/** MekHQ e7adc2c6f universe/enums/HiringHallLevel.java:47-52. */
export enum HiringHallLevel {
  NONE,
  QUESTIONABLE,
  MINOR,
  STANDARD,
  GREAT,
}

export type TechRating = 'Advanced' | 'A' | 'B' | 'C' | 'D' | 'F' | 'Regressed';
export type PlanetaryRating = 'A' | 'B' | 'C' | 'D' | 'F';

export interface IPlanetaryRatings {
  readonly tech: TechRating;
  readonly industry: PlanetaryRating;
  readonly output: PlanetaryRating;
}

/** MegaMek 48fcb2f64 Atmosphere.java, without the standard pressure. */
export type PlanetPressure = 'vacuum' | 'trace' | 'thin' | 'high' | 'very_high';

/** MegaMek 48fcb2f64 AtmosphericTaint.java, without breathable air. */
export type PlanetTaint =
  `${'tainted' | 'toxic'}_${'caustic' | 'poison' | 'flame'}`;

/** The highest life on a planet. The star map keeps a value's place here. */
export const PLANET_LIFE = [
  'none',
  'microbes',
  'plants',
  'insects',
  'fish',
  'amphibians',
  'reptiles',
  'birds',
  'mammals',
] as const;
export type PlanetLife = (typeof PLANET_LIFE)[number];

/** What a planet is. The star map keeps a value's place here. */
export const PLANET_KINDS = [
  'terrestrial',
  'dwarf',
  'giant',
  'gas_giant',
  'ice_giant',
  'belt',
] as const;
export type PlanetKind = (typeof PLANET_KINDS)[number];

/**
 * The facts a book may or may not publish. A fact's place here is its bit in
 * the star map.
 */
export const PLANET_PUBLISHABLE = [
  'gravity',
  'pressure',
  'taint',
  'celsius',
  'water',
  'life',
] as const;
export type PlanetPublishable = (typeof PLANET_PUBLISHABLE)[number];

/**
 * An HPG station's class, the least first (MekHQ e7adc2c6f HPGRating.java). A
 * place in this list is the class's rank, and the enemy points it is worth
 * (ChaosPlanetStrategicValue.java `hpgPoints`).
 */
export const HPG_CLASSES = ['none', 'D', 'C', 'B', 'A'] as const;
export type HpgClass = (typeof HPG_CLASSES)[number];

/** What the source knows about a system's main planet on one day. */
export interface IPlanetFacts {
  /** In G. Absent when the source does not say. */
  readonly gravity?: number;
  /** Absent at standard pressure and when the source does not say. */
  readonly pressure?: PlanetPressure;
  /** The source has neither pressure nor atmosphere for this planet. */
  readonly airUnrecorded?: true;
  /**
   * Absent in breathable air, with no air at all and when the source does not
   * say (4 worlds).
   */
  readonly taint?: PlanetTaint;
  /** In °C. Absent unless extreme (`extremeTemperature`). */
  readonly temperature?: number;
  /** Absent when nobody has rated the planet. */
  readonly ratings?: IPlanetaryRatings;
  /** In °C, at the equator. Absent when nobody recorded it. */
  readonly celsius?: number;
  /** Percent of the surface under water. */
  readonly water?: number;
  readonly life?: PlanetLife;
  readonly kind?: PlanetKind;
  /** Rated as `ratings` are, and absent with them. */
  readonly farming?: PlanetaryRating;
  readonly materials?: PlanetaryRating;
  /**
   * The facts no published book gives. `pressure` and `taint` are listed even
   * without a value; any other only with one.
   */
  readonly unpublished?: readonly PlanetPublishable[];
}
