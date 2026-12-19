/** @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md */
import type { ModuleStyle } from './index';

export enum SurfaceKind {
  /** The launcher fires out of the surface: a torso panel, a shin front. */
  Face = 'face',
  /** It fires along a side of a limb or the torso flank: an outer shin. */
  Side = 'side',
  /** It fires along a top or underside: a shoulder deck, under a forearm. */
  TopOrUnder = 'top-or-under',
  /** It replaces the end of a limb: a forearm socket. */
  End = 'end',
}

export enum BodyRegion {
  Head = 'head',
  Torso = 'torso',
  Arm = 'arm',
  /** Thigh, shin, ankle and foot. */
  Leg = 'leg',
}

export enum LayoutDirection {
  Across = 'across',
  Down = 'down',
  Outward = 'outward',
}

export enum RoomDimension {
  Across = 'across',
  Down = 'down',
  StandOff = 'stand-off',
  Reach = 'reach',
}

export enum GridPattern {
  /** Every line holds the same number of openings. */
  Full = 'full',
  /** One line, outermost or lowest, is one opening short and centred. */
  CentredShortLine = 'centred-short-line',
}

export enum LayoutBasis {
  Owner = 'owner',
  Proposal = 'proposal',
}

/** Room on each kind of surface, in module units. `standOff` is how far the
 * launcher may stand proud of the armour; on an end mount, `overhang` is how
 * far it may spill past the limb's section on each side. */
export type MountSurface =
  | {
      readonly kind: SurfaceKind.Face;
      readonly region: BodyRegion;
      readonly across: number;
      readonly down: number;
      readonly standOff: number;
      readonly recess?: number;
    }
  | {
      readonly kind: SurfaceKind.Side;
      readonly region: BodyRegion;
      readonly down: number;
      readonly reach: number;
      readonly standOff: number;
    }
  | {
      readonly kind: SurfaceKind.TopOrUnder;
      readonly region: BodyRegion;
      readonly across: number;
      readonly reach: number;
      readonly standOff: number;
    }
  | {
      readonly kind: SurfaceKind.End;
      readonly region: BodyRegion;
      readonly across: number;
      readonly down: number;
      readonly reach: number;
      readonly overhang: number;
    };

export interface ILayoutRequest {
  readonly style: ModuleStyle;
  readonly surface: MountSurface;
  /** Centre-to-centre spacing of neighbouring openings. */
  readonly pitch: number;
  /** Wall between the outer openings and the launcher's edge. */
  readonly rim: number;
  /** The launcher's length along the bore. */
  readonly length: number;
}

export interface ILayoutPoint {
  readonly across: number;
  readonly down: number;
  readonly outward: number;
}

export interface IGridLine {
  readonly count: number;
  readonly along: LayoutDirection;
}

export interface ILauncherLayout {
  readonly fits: true;
  readonly basis: LayoutBasis;
  readonly style: ModuleStyle;
  readonly kind: SurfaceKind;
  readonly openings: number;
  /** `columns.count` columns side by side along `columns.along`; each holds
   * up to `rows.count` openings stacked along `rows.along`. */
  readonly columns: IGridLine;
  readonly rows: IGridLine;
  readonly pattern: GridPattern;
  /** Openings in the short line of a `CentredShortLine` pattern. */
  readonly shortLine?: number;
  /** True when the launcher keeps its most compact full rectangle. */
  readonly compact: boolean;
  readonly boreAxis: LayoutDirection;
  /** Size of the launcher's box; the bore axis holds its length. */
  readonly extent: ILayoutPoint;
  /** How far it stands proud of the armour; on an end mount, how far it
   * spills past the limb's section. */
  readonly standOff: number;
  /** Where it bears on the body, relative to its centre: the back face
   * centre on a face or end; the inner face, mid-length, on a side or top,
   * at the top edge on a side so a bigger launcher grows out and down. */
  readonly bearing: ILayoutPoint;
  /** Opening centres relative to the launcher's centre, bore coordinate 0. */
  readonly centres: readonly ILayoutPoint[];
}

export interface ILayoutMisfit {
  readonly fits: false;
  readonly basis: LayoutBasis;
  readonly style: ModuleStyle;
  readonly kind: SurfaceKind;
  /** The preferred grid that does not fit. */
  readonly wanted: {
    readonly columns: IGridLine;
    readonly rows: IGridLine;
    readonly pattern: GridPattern;
  };
  /** The first dimension that stops the preferred layout. */
  readonly limit: RoomDimension;
  readonly need: number;
  readonly have: number;
  readonly reason: string;
  /** When the owner's example does not fit, the layout the proposal rule
   * would use instead, shown for his decision and never chosen silently. */
  readonly alternative?: ILauncherLayout;
}

export type LayoutResult = ILauncherLayout | ILayoutMisfit;

export interface IOwnerExample {
  readonly family: string;
  readonly variant: string;
  readonly rating: number;
  readonly region: BodyRegion;
  readonly kinds: readonly SurfaceKind[];
  readonly columns: number;
  readonly rows: number;
  readonly words: string;
}

const { Side, Face, TopOrUnder } = SurfaceKind;

/** The owner's five examples, 2026-12-18, with his words. Columns and rows
 * in each kind's own directions (see `GRID_AXES`). Nothing else here is his. */
export const OWNER_EXAMPLES: readonly IOwnerExample[] = Object.freeze(
  [
    {
      variant: 'srm',
      rating: 2,
      region: BodyRegion.Leg,
      kinds: [Side],
      columns: 1,
      rows: 2,
      words: 'a single SRM2 … flat against the leg',
    },
    {
      variant: 'srm',
      rating: 4,
      region: BodyRegion.Leg,
      kinds: [Side],
      columns: 2,
      rows: 2,
      words: 'an SRM4 … go two columns',
    },
    {
      variant: 'srm',
      rating: 6,
      region: BodyRegion.Leg,
      kinds: [Side],
      columns: 2,
      rows: 3,
      words: 'a 2x3 rectangle for the larger SRMs',
    },
    {
      variant: 'lrm',
      rating: 5,
      region: BodyRegion.Leg,
      kinds: [Side, Face],
      columns: 1,
      rows: 5,
      words: 'an LRM5 in the foot would just be one column of five',
    },
    {
      variant: 'lrm',
      rating: 5,
      region: BodyRegion.Torso,
      kinds: [Face, TopOrUnder],
      columns: 5,
      rows: 1,
      words: 'an LRM5 on the torso would be 5 like flat',
    },
  ].map((e) => Object.freeze({ family: 'missile', ...e })),
);
