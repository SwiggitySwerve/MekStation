/**
 * Shared vocabulary of the tabletop tag layout: detail levels, anchor slots,
 * screen geometry, the input item, plate metrics and the placement result.
 */

export enum LabelDetail {
  Full = 'full',
  Short = 'short',
  Arrow = 'arrow',
}

export enum LabelSlot {
  Above = 'above',
  AboveRight = 'aboveRight',
  AboveLeft = 'aboveLeft',
  Right = 'right',
  Left = 'left',
  AboveHigh = 'aboveHigh',
  Below = 'below',
}

export interface ILabelPoint {
  readonly x: number;
  readonly y: number;
}

export interface ILabelRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The cost and tap reservation in a tile beside the acting unit. */
export interface INearbyPrice {
  readonly key: string;
  readonly ring: number;
  readonly price: ILabelRect;
  readonly tap: ILabelRect;
}

export interface ILabelLayoutItem {
  readonly nearbyPrices?: readonly INearbyPrice[];
  readonly id: string;
  /** Lifted unit centre in screen CSS px. */
  readonly anchor: ILabelPoint;
  /** Lower places first. */
  readonly priority: number;
  readonly fullText: string;
  readonly shortText: string;
  /** False drops the name entirely (extreme zoom for ordinary units). */
  readonly namesAllowed: boolean;
  /** A tappable name must not intercept a movement choice while focused. */
  readonly interactive?: boolean;
  /** Keep the camera toggle available when nearby movement cells are dense. */
  readonly focused?: boolean;
  /** Look past a dense ring of costs for the acting unit's name. */
  readonly protectCosts?: boolean;
  /** A watched hit or pilot loss must survive even when a leader cannot. */
  readonly reading?: boolean;
  readonly statusWidth?: number;
  /** Drawn silhouette box; defaults to the tallest measured kit. */
  readonly model?: ILabelModelBounds;
  /** Chosen target: the tag also reserves its marker footprint. */
  readonly marked?: boolean;
}

/**
 * Screen-aligned silhouette box around the lifted centre, in world units at
 * zoom 1 (keyline included). `top` is negative: up the screen.
 */
export interface ILabelModelBounds {
  readonly top: number;
  readonly bottom: number;
  readonly halfWidth: number;
}

/** Inner layout of a name plate, all in CSS px from the plate's left/top. */
export interface ILabelPlateMetrics {
  readonly height: number;
  readonly fontPx: number;
  /**
   * Advance per character for the fallback estimate (bold, generous), used
   * only when no measured width is available (SSR, jsdom, first render).
   */
  readonly charPx: number;
  readonly wellPx: number;
  readonly wellInset: number;
  readonly glyphCx: number;
  /** Half extent of the side glyph (disc radius, diamond half-diagonal). */
  readonly glyphHalf: number;
  readonly textLeft: number;
  readonly rightPad: number;
  readonly radius: number;
}

export interface ILabelLayoutMetrics {
  /** CSS px per world unit at the current zoom. */
  readonly scale: number;
  /** Visible screen rect in the anchors' px space; omitted means unbounded. */
  readonly viewport?: ILabelRect | null;
  /**
   * Measured advance of `text` in the plate's real font, CSS px. Omitted, or
   * a non-finite or non-positive result, falls back to the char estimate.
   */
  readonly measureText?: LabelTextMeasure | null;
  /**
   * Screen rects names should keep off (compact movement cost chips), in the
   * anchors' px space. Preferred only: names fall back to the plain layout.
   */
  readonly keepouts?: readonly ILabelRect[] | null;
  /** Controls, route badges and movement marks. An acting name may cover prices. */
  readonly controls?: readonly ILabelRect[];
  /** Window bounds only. Movement prices never hide a unit. */
  readonly windows?: readonly ILabelRect[] | null;
  /** Opaque controls such as the firing rails must never cover a name. */
  readonly requireClearNames?: boolean;
  /** Find a nearby compact plate before abbreviating a live unit name. */
  readonly nearbyNames?: boolean;
  /** Finished boards can replace a long detour with a local focus target. */
  readonly finished?: boolean;
}

export type LabelTextMeasure = (
  text: string,
  plate: ILabelPlateMetrics,
) => number;

export interface ILabelPlacement {
  readonly id: string;
  readonly detail: LabelDetail;
  readonly slot: LabelSlot;
  /** Absolute screen CSS px. */
  readonly rect: ILabelRect;
  /** Size of the direction well (chip or plate's left well), CSS px. */
  readonly wellSize: number;
  /** Plate metrics; null for a bare direction chip. */
  readonly plate: ILabelPlateMetrics | null;
  /** Thin line from tag to model when the tag sits away from the head. */
  readonly leader: {
    readonly from: ILabelPoint;
    /** Turns of an outlined connector, plate end first. */
    readonly bends?: readonly ILabelPoint[];
    readonly to: ILabelPoint;
  } | null;
  /** True only when no free slot existed and the chip was forced. */
  readonly overlapped: boolean;
  /** Extra room around a folded arrow for the existing focus button. */
  readonly focusChip?: boolean;
  /** Local holes through which the underlying destinations receive taps. */
  readonly focusCutouts?: readonly ILabelRect[];
  readonly replacedPrices?: ReadonlySet<string>;
}
