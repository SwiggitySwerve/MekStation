/** What a battlefield site may be. */
import type {
  PlanetKind,
  PlanetLife,
  PlanetPressure,
  PlanetPublishable,
} from '../starmap/StarSystem';
import type {
  ISiteProfile,
  Landform,
  Settlement,
  SiteClimate,
  SiteWater,
} from './SiteProfile';

/** What the player may fix by hand. Everything else follows from these. */
export type SiteChoices = Partial<
  Pick<
    ISiteProfile,
    'climate' | 'latitude' | 'landform' | 'water' | 'settlement'
  >
>;

/** One entry of a list in the form. With a `reason` it cannot be chosen. */
export interface ISiteOption<T extends string> {
  readonly value: T;
  /** One sentence, e.g. "Lakes freeze below 0 °C." */
  readonly reason?: string;
}

export interface ISiteOptions {
  readonly climate: readonly ISiteOption<SiteClimate>[];
  readonly landform: readonly ISiteOption<Landform>[];
  readonly water: readonly ISiteOption<SiteWater>[];
  readonly settlement: readonly ISiteOption<Settlement>[];
}

/**
 * The facts of a planet that decide its sites. The engine may not import the
 * star map, so `climateFactsOf` in `packages/play` fills this in.
 */
export interface IClimateFacts {
  /** Names the world in the random streams. */
  readonly id: string;
  readonly gravity?: number;
  /** Absent at standard pressure and when the source does not say. */
  readonly pressure?: PlanetPressure | 'standard';
  /**
   * `tainted_*` or `toxic_*`, as the star map keeps it. Absent: breathable, no
   * air at all or not recorded.
   */
  readonly taint?: string;
  /** Nobody recorded the air, so an absent pressure does not mean standard. */
  readonly airUnrecorded?: true;
  /** At the equator. Absent: nobody recorded it. */
  readonly celsius?: number;
  /** Percent of the surface under water. */
  readonly water?: number;
  readonly life?: PlanetLife;
  readonly kind?: PlanetKind;
  readonly population?: number;
  /** Letters A (best) to F; the star map writes "none" (X) as F. */
  readonly industry?: string;
  readonly farming?: string;
  /**
   * The facts no published book gives. `pressure` and `taint` are listed even
   * without a value, unless `airUnrecorded`; any other only with one.
   */
  readonly unpublished?: readonly PlanetPublishable[];
}
