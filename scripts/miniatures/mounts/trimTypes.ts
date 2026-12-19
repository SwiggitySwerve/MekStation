/**
 * Shapes and failures of the trim kernel (`trim.ts`): cut a baked
 * protrusion off one shell of a source print at a plane and cap the cut.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
export type TrimVec = readonly [number, number, number];

/** The indexed print, as `loadSource` returns it. Only these fields are read. */
export interface ITrimMesh {
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
  readonly shells: readonly {
    readonly id: number;
    /** Triangle ordinals of the shell, ascending. */
    readonly triangles: readonly number[];
  }[];
}

export interface ITrimPlane {
  readonly point: TrimVec;
  /** Points toward the part to remove. Any non-zero length; it is normalised. */
  readonly normal: TrimVec;
}

export enum TrimBoxFrame {
  /** Source x, y, z. */
  World = 'world',
  /** Plane coordinates from the plane point: along `axes.u`, along
   * `axes.v`, and height along the normal. Use it when a sloped face puts
   * neighbours inside any world-aligned box. */
  Plane = 'plane',
}

export interface ITrimBox {
  /** Default `TrimBoxFrame.World`. */
  readonly frame?: TrimBoxFrame;
  readonly lo: TrimVec;
  readonly hi: TrimVec;
}

export interface ITrimCut {
  /** Shell ordinal in `ITrimMesh.shells`. */
  readonly shell: number;
  readonly plane: ITrimPlane;
  /** Source-space bounds of what may be removed. */
  readonly box: ITrimBox;
  /** Vertices closer to the plane than this count as on it. Default
   * `1e-5 × max(1, largest absolute coordinate of the shell)`. */
  readonly tolerance?: number;
  /** Default `TrimMode.Remove`. */
  readonly mode?: TrimMode;
}

export enum TrimMode {
  /** Delete the selected pieces and cap the body. */
  Remove = 'remove',
  /** Keep the selected pieces as a separate closed part, capped on the
   * plane facing the body, after the body's triangles. */
  Split = 'split',
}

export enum TrimFailure {
  Input = 'input',
  PlaneMisses = 'plane-misses',
  NothingSelected = 'nothing-selected',
  Ambiguous = 'ambiguous',
  OpenBoundary = 'open-boundary',
  Inverted = 'inverted',
}

export class TrimError extends Error {
  constructor(
    readonly failure: TrimFailure,
    message: string,
  ) {
    super(message);
    this.name = 'TrimError';
  }
}

export const isTrimError = (e: unknown): e is TrimError =>
  e instanceof TrimError;

/** One flat cap: an outline and the holes inside it, on the cut plane. */
export interface ITrimCap {
  /** Outline plus holes. */
  readonly loops: number;
  readonly vertices: number;
  readonly triangles: number;
  /** Covered area (outline minus holes), source units squared. */
  readonly area: number;
  /** Area-weighted centre of the covered surface. */
  readonly centre: TrimVec;
  /** Extent of the outline along the plane axes `u` and `v`. */
  readonly size: readonly [number, number];
  readonly lo: TrimVec;
  readonly hi: TrimVec;
}

/** A connected part of the shell on the removal side of the plane. */
export interface ITrimPiece {
  readonly lo: TrimVec;
  readonly hi: TrimVec;
  /** Source triangles wholly or partly in the piece. */
  readonly triangles: number;
  readonly removed: boolean;
}

/** What the kernel did with irregular input, so a caller can log it. */
export interface ITrimNotes {
  /** Vertex ids that share an exact position with an earlier id. */
  readonly welded: number;
  /** Shell triangles whose corners weld to fewer than three points. */
  readonly collapsed: number;
  /** Shell triangles with zero area (collapsed or collinear). */
  readonly zeroArea: number;
  /** Vertices within tolerance of the plane but not exactly on it. */
  readonly snapped: number;
  /** In-plane triangles removed with the piece they close. */
  readonly coplanarRemoved: number;
  /** Boundary edges listed twice (doubled geometry), used once. */
  readonly duplicateEdges: number;
  /** Opposite boundary edge pairs that cancel (fins, flipped doubles). */
  readonly cancelledEdges: number;
  /** Zero-area cap triangles, kept because the surface needs their edges
   * (a fan through collinear boundary points). */
  readonly thinCapTriangles: number;
  /** Boundary loops with zero area (all points on one line), left unfilled. */
  readonly flatLoops: number;
}

export interface ITrimResult {
  /** The input positions unchanged, then one vertex per cut edge. */
  readonly positions: Float32Array;
  /** Source triangle order: removed ones dropped, clipped ones replaced in
   * place by their kept part, then the cap triangles. */
  readonly indices: Uint32Array;
  /** Source triangle ordinal of each output triangle, or -1 for a cap. */
  readonly origin: Int32Array;
  /** First output triangle of the split-off part; equals the triangle
   * count when nothing is split off. */
  readonly split: number;
  /** Source triangles removed outright, ascending. */
  readonly removed: readonly number[];
  /** Source triangles replaced by their kept part, ascending. */
  readonly clipped: readonly number[];
  /** Output triangles that are new: kept parts of clipped ones plus caps. */
  readonly added: number;
  readonly capTriangles: number;
  readonly caps: readonly ITrimCap[];
  /** The cap faces `normal`; sizes are measured along `u` and `v`. */
  readonly axes: {
    readonly normal: TrimVec;
    readonly u: TrimVec;
    readonly v: TrimVec;
  };
  readonly pieces: readonly ITrimPiece[];
  readonly tolerance: number;
  /** Largest distance of a cap vertex from the plane. */
  readonly maxCapDeviation: number;
  readonly notes: ITrimNotes;
  /** SHA-256 of output positions then indices, as raw bytes. */
  readonly digest: string;
  /** SHA-256 of the cap triangles' corner coordinates as float32, in order. */
  readonly capDigest: string;
}
