/**
 * The one owner of weapon sizes. A weapon has one size per weight class of
 * the mech: the printed barrel, the room and the number of guns never change
 * it. The numbers of the guns live in weaponSizes.json, which
 * scripts/miniatures/weaponSizes.ts remakes whole from the reviewed table of
 * gun modules. A round housing is no module and has no entry there, so its
 * two numbers stand here, at drumBox.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { getWeightClass, WeightClass } from '@/types/enums/WeightClass';

import type { ModuleStyle } from './weapons';

import { boardScaleFactor } from '../battleMiniatures/boardScale';
import {
  HEEL_INSET,
  type IBarrelFit,
  type ISeatHardpoint,
  type ISeatSaddle,
} from '../miniatureHierarchy/hardpoints';
import { G } from '../miniatureWorkshop/sculpture/sculpt';
import { groupBounds } from './surfaces';
import { LEVELS, sculpt, surfaces, type MountLevel } from './weaponGeometry';
import { sculptModule } from './weapons';
import { drumReach, drumRows, isLauncherStyle } from './weapons/layout';
import data from './weaponSizes.json';

export type WeaponKind = 'gun' | 'array' | 'tube-lrm' | 'tube-srm';

interface IStyleSize {
  readonly kind: WeaponKind;
  /** Clear width of one tube of the module at scale 1. */
  readonly mouth?: number;
  readonly box?: number;
  readonly factor?: number;
  /** Length factor per class where it differs from the rule. */
  readonly length?: Readonly<Record<string, number>>;
}

export interface IWeaponSizes {
  readonly step: number;
  readonly gun: number;
  readonly length: number;
  readonly tube: Readonly<Record<'lrm' | 'srm', number>>;
  readonly classes: readonly string[];
  readonly useStyle: Readonly<Record<string, string>>;
  readonly styles: Readonly<Record<string, IStyleSize>>;
  /** Length factor per chassis and style where a mech keeps its own. */
  readonly mechLength: Readonly<
    Record<string, Readonly<Record<string, number>>>
  >;
}

export const WEAPON_SIZES = data as unknown as IWeaponSizes;

/** The mech which carries the gun. */
export interface IGunSizing {
  readonly tonnage: number;
  /** Table id of the body, for a length the owner kept on that mech. */
  readonly chassisId?: string;
  /** Length of the same weapon on another seat of the mech, in body units
   * from where it stands to its muzzle, for the one gun being drawn. It
   * takes the place of the table's length. See loadoutSizing.ts. */
  readonly twinReach?: number;
  /** Where a gun stands on its half of a shared cradle, and that half, in
   * body units. See seatCradle.ts. */
  readonly cradle?: { readonly x: number; readonly saddle: ISeatSaddle };
}

/** Factors on the module at scale 1, giving body units. */
export interface IGunFactors {
  /** Width and height. */
  readonly across: number;
  readonly along: number;
  /** Clear width of one launcher tube, in body units. */
  readonly mouth?: number;
}

export interface IGunBox {
  readonly width: number;
  readonly height: number;
  readonly length: number;
}

// The enum also names vehicles and ships; a mech only reaches these.
const STEPS: Readonly<Partial<Record<WeightClass, number>>> = {
  [WeightClass.ULTRALIGHT]: 0,
  [WeightClass.LIGHT]: 0,
  [WeightClass.MEDIUM]: 1,
  [WeightClass.HEAVY]: 2,
  [WeightClass.ASSAULT]: 3,
  [WeightClass.SUPERHEAVY]: 4,
};

/** Mech tonnages are steps of 5 t; a value between counts as the next. */
export function weightStep(tonnage: number): number {
  if (!(Number.isFinite(tonnage) && tonnage > 0))
    throw Error('No table size without a tonnage: ' + tonnage);
  const step = STEPS[getWeightClass(Math.ceil(tonnage / 5) * 5)];
  if (step === undefined) throw Error('Not a mech tonnage: ' + tonnage);
  return step;
}

/** The same map size for every mech of a class, so the board scale of the
 * mech is divided out. */
export function gunFactors(
  style: ModuleStyle,
  { tonnage, chassisId }: IGunSizing,
  table: IWeaponSizes = WEAPON_SIZES,
): IGunFactors {
  const step = weightStep(tonnage);
  const entry = table.styles[style];
  if (!entry) throw Error('No size entry for weapon style ' + style);
  const grow = table.step ** step / boardScaleFactor(tonnage);
  const owned =
    (chassisId ? table.mechLength[chassisId]?.[style] : undefined) ??
    entry.length?.[table.classes[step]];
  const tube =
    entry.kind === 'tube-lrm'
      ? table.tube.lrm
      : entry.kind === 'tube-srm'
        ? table.tube.srm
        : undefined;
  const rule = entry.factor ?? 1;
  const along =
    owned !== undefined
      ? owned / boardScaleFactor(tonnage)
      : table.length * grow * (tube === undefined ? rule : 1);
  if (tube === undefined) {
    const across = table.gun * grow * rule;
    // A launcher of one round: its module's own opening, at the gun's factor.
    const mouth = entry.mouth && entry.mouth * across;
    return { across, along, ...(mouth ? { mouth } : {}) };
  }
  return {
    across: ((tube * grow) / entry.mouth!) * (entry.box ?? 1),
    along,
    mouth: tube * grow,
  };
}

const natives = new Map<string, readonly number[]>();

/** Width, height and length of a gun of one detail level, in body units:
 * the module of that level at its table factors, or at its twin's length. */
export function gunExtents(
  style: ModuleStyle,
  level: MountLevel,
  sizing: IGunSizing,
): IGunBox {
  const key = style + '/' + level;
  let size = natives.get(key);
  if (!size) {
    const { lo, hi } = groupBounds(
      surfaces(sculpt(level, (f) => sculptModule(f, style))),
      G.Upper,
    );
    size = [hi[0] - lo[0], hi[2] - lo[2], hi[1] - lo[1], hi[1]];
    natives.set(key, size);
  }
  const { across, along } = gunFactors(style, sizing);
  const { twinReach } = sizing;
  return {
    width: size[0] * across,
    height: size[1] * across,
    length: size[2] * (twinReach === undefined ? along : twinReach / size[3]),
  };
}

/** The wall of a round housing around its tubes, in LRM tubes of the class. */
const DRUM_RIM = 0.82;
/** A round housing is this much longer than the box of the same launcher. */
const DRUM_LENGTH = 1.35;

/** The round housing of a launcher: just wide enough for its tubes and one
 * rim, so each launcher has its own size and keeps it at both levels. Every
 * other weapon has none. */
export function drumBox(
  style: ModuleStyle,
  sizing: IGunSizing,
): IGunBox | undefined {
  const rows = drumRows(style);
  const { mouth } = gunFactors(style, sizing);
  if (!rows || !mouth) return;
  const rim = DRUM_RIM * gunFactors('missile.lrm.s2.r10', sizing).mouth!;
  const width = 2 * ((drumReach(rows) + 0.5) * mouth + rim);
  const length = gunBox(style, sizing).length * DRUM_LENGTH;
  return { width, height: width, length };
}

/** The size of a gun on this seat, where a launcher may lie in a round
 * housing instead of its box. */
export function seatedExtents(
  seat: Pick<ISeatHardpoint, 'extraPoint'>,
  style: ModuleStyle,
  level: MountLevel,
  sizing: IGunSizing,
): IGunBox {
  return (
    (seat.extraPoint?.drum && drumBox(style, sizing)) ??
    gunExtents(style, level, sizing)
  );
}

/** The larger of the two detail levels, so a point fits or fails alike at
 * both. */
export function gunBox(style: ModuleStyle, sizing: IGunSizing): IGunBox {
  const [a, b] = LEVELS.map((level) => gunExtents(style, level, sizing));
  return {
    width: Math.max(a.width, b.width),
    height: Math.max(a.height, b.height),
    length: Math.max(a.length, b.length),
  };
}

/** Two sizes within this share of each other are the same size. */
export const SIZE_TOLERANCE = 0.01;

/** The face stands out less than half its smaller side. */
export function isShallow(fit: IBarrelFit): boolean {
  return fit.front - HEEL_INSET < Math.min(fit.width, fit.height) / 2;
}

/** A shallow face of several ports comes off a backing. Its depth is not the
 * length of a gun. */
export function isPortFace(fit: IBarrelFit): boolean {
  return fit.sleeveWells !== undefined && isShallow(fit);
}

/** Seat units by which a gun moves forward to show its muzzle past the collar
 * it stands in. `reach` is from its origin to its muzzle, in body units. */
export function collarTravel(
  { anchor, collarFront, barrelFit, podFace, emptyCover }: ISeatHardpoint,
  style: ModuleStyle,
  reach: number,
): number {
  if (collarFront === undefined || (podFace?.profile && emptyCover)) return 0;
  if (barrelFit && !isLauncherStyle(style)) return 0;
  return Math.max(0, collarFront + 0.65 - reach / anchor.rest.scale);
}

/** A gun as short as a lens is worth its place only where it shows and holds.
 * It stands out of the armor by a quarter of its thickness: on armor which
 * slopes 1 in 2 the surface rises that much from its middle to its rim, so
 * the whole rim is still in front. And its back stays in the armor where a
 * collar moves it forward. */
export function standsOut(
  seat: ISeatHardpoint,
  style: ModuleStyle,
  reach: number,
  sizing: IGunSizing,
): boolean {
  const { width, height } = gunBox(style, sizing);
  const { scale } = seat.anchor.rest;
  return (
    reach - HEEL_INSET * scale >= Math.min(width, height) / 4 &&
    collarTravel(seat, style, reach) < HEEL_INSET
  );
}

/** Body units from the seat origin to the artist's muzzle. A gun alone on a
 * seat with a printed barrel keeps it, longer or shorter than the table,
 * whether the barrel was measured or estimated. A face of ports, an estimate
 * whose muzzle would be covered, an extra point and a launcher give none. */
export function artistReach(
  seat: ISeatHardpoint,
  style: ModuleStyle,
): number | undefined {
  if (seat.extraPoint || isLauncherStyle(style)) return;
  if (seat.muzzle !== undefined) return seat.muzzle;
  const fit = seat.barrelFit;
  if (!fit || isPortFace(fit)) return;
  if (fit.estimated && seat.coveredLengths?.includes(seat.id)) return;
  return fit.front * seat.anchor.rest.scale;
}
