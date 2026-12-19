/**
 * The launcher layout rule: how a launcher's openings are laid out, and how
 * far it stands off, on the surface it mounts to. This file is the rule's one
 * owner. It is pure and read-only; nothing in the builder calls it yet.
 *
 * The owner's words (18 December 2026): every weapon as flush against the
 * unit as possible; an oblong weapon is turned so it juts out least; a
 * launcher's grid depends on where it mounts. His five examples are
 * `OWNER_EXAMPLES`. Everything else here is a proposal, marked as such in
 * each result, and recorded in .review/mount-rollout-20261218/layout.
 *
 * Frame. Every result is in its surface's own frame, with three axes:
 * `outward` (away from the armour), `down` (down a limb or panel) and
 * `across`. One of them is the bore: `outward` for a face or end mount,
 * `across` for a side mount (fore and aft along the shin), `down` for a top
 * or under mount (fore and aft along the deck). The frame has no
 * handedness, so a mirrored seat takes the same layout mirrored; every
 * layout is symmetric across its mid-line, so that mirror is exact.
 * @spec openspec/changes/roll-out-prepared-weapon-mounts/specs/unit-sprite-system/spec.md
 */
import { isModuleStyle, parseStyle, type ModuleStyle } from './index';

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

const LAUNCHER_FAMILIES = new Set(['missile', 'streak', 'rocket']);
const SINGLE_ROUND = new Set(['thunderbolt', 'narc', 'grenade']);
/** Full lines of a centred-short-line pattern hold at least this many. */
const SHORT_LINE_MIN = 3;
const EPS = 1e-9;

export function isLauncherStyle(value: unknown): value is ModuleStyle {
  return (
    isModuleStyle(value) && LAUNCHER_FAMILIES.has(parseStyle(value).family)
  );
}

/** Openings a launcher shows: one per missile in a salvo; a Thunderbolt,
 * NARC or grenade launcher fires one round from one opening. */
export function launcherOpenings(style: ModuleStyle): number {
  const { variant, rating } = parseStyle(style);
  if (variant !== undefined && SINGLE_ROUND.has(variant)) return 1;
  if (rating === undefined) throw Error(style + ' has no rating');
  return rating;
}

/** Which way columns are counted, which way rows run, and the bore. */
const { Across: A, Down: D, Outward: O } = LayoutDirection;
const GRID_AXES: Record<
  SurfaceKind,
  readonly [LayoutDirection, LayoutDirection, LayoutDirection]
> = {
  [SurfaceKind.Face]: [A, D, O],
  [SurfaceKind.Side]: [O, D, A],
  [SurfaceKind.TopOrUnder]: [A, O, D],
  [SurfaceKind.End]: [A, D, O],
};

interface ICandidate {
  readonly columns: number;
  readonly rows: number;
  readonly pattern: GridPattern;
}

interface ICheck {
  readonly dimension: RoomDimension;
  readonly need: number;
  readonly have: number;
}

const point = (
  across: number,
  down: number,
  outward: number,
): ILayoutPoint => ({
  across: across + 0,
  down: down + 0,
  outward: outward + 0,
});

function place(
  direction: LayoutDirection,
  value: number,
  into: Record<LayoutDirection, number>,
): void {
  into[direction] = value;
}

/** Every full rectangle, and every centred-short-line pattern whose lines
 * run parallel to the surface (side, top) or across (face, end). */
function candidates(n: number, kind: SurfaceKind): ICandidate[] {
  const out: ICandidate[] = [];
  for (let a = 1; a <= n; a++)
    if (n % a === 0)
      out.push({ columns: a, rows: n / a, pattern: GridPattern.Full });
  const linesAreColumns = kind === SurfaceKind.Side;
  for (let lines = 2; lines <= n + 1; lines++) {
    const per = (n + 1) / lines;
    if (!Number.isInteger(per) || per < SHORT_LINE_MIN) continue;
    out.push(
      linesAreColumns
        ? { columns: lines, rows: per, pattern: GridPattern.CentredShortLine }
        : { columns: per, rows: lines, pattern: GridPattern.CentredShortLine },
    );
  }
  return out;
}

/** The most compact full rectangle: the factor pair closest to square. */
function isCompact(c: ICandidate, n: number): boolean {
  if (c.pattern !== GridPattern.Full) return false;
  let best = 1;
  for (let a = 1; a * a <= n; a++) if (n % a === 0) best = a;
  return Math.min(c.columns, c.rows) === best;
}

function measure(c: ICandidate, request: ILayoutRequest) {
  const { surface: s, pitch, rim, length } = request;
  const colsExt = c.columns * pitch + 2 * rim,
    rowsExt = c.rows * pitch + 2 * rim;
  const checks: ICheck[] = [];
  let standOff: number;
  let longAlongRoom = true;
  switch (s.kind) {
    case SurfaceKind.Face:
      standOff = Math.max(0, length - (s.recess ?? 0));
      checks.push(
        { dimension: RoomDimension.Across, need: colsExt, have: s.across },
        { dimension: RoomDimension.Down, need: rowsExt, have: s.down },
        { dimension: RoomDimension.StandOff, need: standOff, have: s.standOff },
      );
      longAlongRoom =
        colsExt === rowsExt || colsExt > rowsExt === s.across >= s.down;
      break;
    case SurfaceKind.Side:
      standOff = colsExt;
      checks.push(
        { dimension: RoomDimension.Down, need: rowsExt, have: s.down },
        { dimension: RoomDimension.StandOff, need: colsExt, have: s.standOff },
        { dimension: RoomDimension.Reach, need: length, have: s.reach },
      );
      break;
    case SurfaceKind.TopOrUnder:
      standOff = rowsExt;
      checks.push(
        { dimension: RoomDimension.Across, need: colsExt, have: s.across },
        { dimension: RoomDimension.StandOff, need: rowsExt, have: s.standOff },
        { dimension: RoomDimension.Reach, need: length, have: s.reach },
      );
      break;
    case SurfaceKind.End:
      standOff = Math.max(0, (colsExt - s.across) / 2, (rowsExt - s.down) / 2);
      checks.push(
        {
          dimension: RoomDimension.Across,
          need: colsExt,
          have: s.across + 2 * s.overhang,
        },
        {
          dimension: RoomDimension.Down,
          need: rowsExt,
          have: s.down + 2 * s.overhang,
        },
        { dimension: RoomDimension.Reach, need: length, have: s.reach },
      );
      longAlongRoom =
        colsExt === rowsExt || colsExt > rowsExt === s.across >= s.down;
      break;
    default:
      throw Error(
        'Unknown surface kind ' + String((s as { kind: unknown }).kind),
      );
  }
  const failures = checks.filter((k) => k.need > k.have + EPS);
  return { colsExt, rowsExt, standOff, failures, longAlongRoom };
}

function layout(
  c: ICandidate,
  request: ILayoutRequest,
  n: number,
  basis: LayoutBasis,
): ILauncherLayout {
  const { surface, pitch, length } = request;
  const kind = surface.kind;
  const [colAxis, rowAxis, boreAxis] = GRID_AXES[kind];
  const { colsExt, rowsExt, standOff } = measure(c, request);
  const short = c.pattern === GridPattern.CentredShortLine;
  const centres: ILayoutPoint[] = [];
  const at = (col: number, row: number) => {
    const p = { across: 0, down: 0, outward: 0 };
    place(colAxis, col * pitch, p);
    place(rowAxis, row * pitch, p);
    centres.push(point(p.across, p.down, p.outward));
  };
  for (let j = 0; j < c.rows; j++)
    for (let i = 0; i < c.columns; i++) {
      // The short line is the outermost column on a side, else the last row.
      const inShort =
        short &&
        (kind === SurfaceKind.Side ? i === c.columns - 1 : j === c.rows - 1);
      if (
        inShort &&
        (kind === SurfaceKind.Side ? j === c.rows - 1 : i === c.columns - 1)
      )
        continue;
      const colSpan =
        inShort && kind !== SurfaceKind.Side ? c.columns - 1 : c.columns;
      const rowSpan =
        inShort && kind === SurfaceKind.Side ? c.rows - 1 : c.rows;
      at(i - (colSpan - 1) / 2, j - (rowSpan - 1) / 2);
    }
  const ext = { across: 0, down: 0, outward: 0 };
  place(colAxis, colsExt, ext);
  place(rowAxis, rowsExt, ext);
  place(boreAxis, length, ext);
  const bearing = { across: 0, down: 0, outward: 0 };
  if (kind === SurfaceKind.Face || kind === SurfaceKind.End)
    bearing.outward = -length / 2;
  else bearing.outward = -ext.outward / 2;
  if (kind === SurfaceKind.Side) bearing.down = -ext.down / 2;
  return {
    fits: true,
    basis,
    style: request.style,
    kind,
    openings: n,
    columns: { count: c.columns, along: colAxis },
    rows: { count: c.rows, along: rowAxis },
    pattern: c.pattern,
    ...(short
      ? { shortLine: kind === SurfaceKind.Side ? c.rows - 1 : c.columns - 1 }
      : {}),
    compact: isCompact(c, n),
    boreAxis,
    extent: point(ext.across, ext.down, ext.outward),
    standOff,
    bearing: point(bearing.across, bearing.down, bearing.outward),
    centres,
  };
}

function misfit(
  c: ICandidate,
  request: ILayoutRequest,
  basis: LayoutBasis,
  alternative?: ILauncherLayout,
): ILayoutMisfit {
  const { failures } = measure(c, request);
  const first = failures[0];
  const [colAxis, rowAxis] = GRID_AXES[request.surface.kind];
  const shape = `${c.columns} column(s) by ${c.rows} row(s)`;
  const why = failures
    .map(
      (k) =>
        `${k.dimension} needs ${k.need.toFixed(3)}, has ${k.have.toFixed(3)}`,
    )
    .join('; ');
  return {
    fits: false,
    basis,
    style: request.style,
    kind: request.surface.kind,
    wanted: {
      columns: { count: c.columns, along: colAxis },
      rows: { count: c.rows, along: rowAxis },
      pattern: c.pattern,
    },
    limit: first.dimension,
    need: first.need,
    have: first.have,
    reason: `${request.style} as ${shape} does not fit this ${request.surface.kind} surface: ${why}`,
    ...(alternative ? { alternative } : {}),
  };
}

/** Preference among candidates that ignore fit: most compact full
 * rectangle, least stand-off, squarest, full before short line, long side
 * along the panel's long side, then fewer rows and fewer columns. */
function rank(cands: ICandidate[], request: ILayoutRequest, n: number) {
  const keyed = cands.map((c) => {
    const m = measure(c, request);
    return {
      c,
      fits: m.failures.length === 0,
      key: [
        isCompact(c, n) ? 0 : 1,
        m.standOff,
        Math.max(c.columns, c.rows) / Math.min(c.columns, c.rows),
        c.pattern === GridPattern.Full ? 0 : 1,
        m.longAlongRoom ? 0 : 1,
        c.rows,
        c.columns,
      ],
    };
  });
  keyed.sort((a, b) => {
    for (let k = 0; k < a.key.length; k++) {
      const d = a.key[k] - b.key[k];
      if (Math.abs(d) > EPS) return d;
    }
    return 0;
  });
  return keyed;
}

function proposal(request: ILayoutRequest, n: number): LayoutResult {
  const ranked = rank(candidates(n, request.surface.kind), request, n);
  const chosen = ranked.find((r) => r.fits);
  if (chosen) return layout(chosen.c, request, n, LayoutBasis.Proposal);
  return misfit(ranked[0].c, request, LayoutBasis.Proposal);
}

function ownerExample(request: ILayoutRequest): IOwnerExample | undefined {
  const { family, variant, rating } = parseStyle(request.style);
  const { kind, region } = request.surface;
  return OWNER_EXAMPLES.find(
    (e) =>
      e.family === family &&
      e.variant === variant &&
      e.rating === rating &&
      e.region === region &&
      e.kinds.includes(kind),
  );
}

function validate(request: ILayoutRequest): void {
  if (!isLauncherStyle(request.style))
    throw Error(request.style + ' is not a launcher');
  const numbers: [string, unknown][] = [
    ['pitch', request.pitch],
    ['rim', request.rim],
    ['length', request.length],
    ...Object.entries(request.surface).filter(
      ([k, v]) => k !== 'kind' && k !== 'region' && v !== undefined,
    ),
  ];
  for (const [name, value] of numbers)
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0)
      throw Error(
        `layout ${name} must be a finite number of at least 0, got ${value}`,
      );
  if (request.pitch <= 0) throw Error('layout pitch must be greater than 0');
  if (request.length <= 0) throw Error('layout length must be greater than 0');
}

function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const v of Object.values(value)) freeze(v);
    Object.freeze(value);
  }
  return value;
}

/** Resolve a launcher's layout on one surface, or say why it does not fit.
 * Order: the owner's example exactly where one applies; then any layout
 * that fits, ranked as in `rank`. Never a silent fallback: a misfit names
 * the first dimension that stops the preferred layout. */
export function resolveLauncherLayout(request: ILayoutRequest): LayoutResult {
  validate(request);
  const n = launcherOpenings(request.style);
  const example = ownerExample(request);
  if (!example) return freeze(proposal(request, n));
  const c: ICandidate = {
    columns: example.columns,
    rows: example.rows,
    pattern: GridPattern.Full,
  };
  if (measure(c, request).failures.length === 0)
    return freeze(layout(c, request, n, LayoutBasis.Owner));
  const alt = proposal(request, n);
  return freeze(
    misfit(c, request, LayoutBasis.Owner, alt.fits ? alt : undefined),
  );
}
