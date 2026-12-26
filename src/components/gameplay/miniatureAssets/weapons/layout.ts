import {
  GridPattern,
  LayoutBasis,
  LayoutDirection,
  OWNER_EXAMPLES,
  RoomDimension,
  SurfaceKind,
  type BodyRegion,
  type ILauncherLayout,
  type ILayoutMisfit,
  type ILayoutPoint,
  type ILayoutRequest,
  type IOwnerExample,
  type LayoutResult,
} from './layoutTypes';
/**
 * The launcher layout rule: how a launcher's openings are laid out, and how
 * far it stands off, on the surface it mounts to. This file is the rule's one
 * owner. The custom assembler also uses it for fixed-size pod openings.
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
import { isModuleStyle, parseStyle, type ModuleStyle } from './styles';
export * from './layoutTypes';

const LAUNCHER_FAMILIES = new Set(['missile', 'streak', 'rocket']);
const SINGLE_ROUND = new Set(['thunderbolt', 'narc', 'grenade']);
/** Full lines of a centred-short-line pattern hold at least this many. */
const SHORT_LINE_MIN = 3;
const EPS = 1e-9;

/** Space reserved by the frame around a launcher face in native units. */
export const FACE_RIM = 0.14;
export const FACE_CHEEK_INSET = 0.287;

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

/** Tubes per row, top to bottom, that fill the front of a round housing
 * (drumRack.ts), by the number of tubes. */
const DRUM_ROWS: Readonly<Record<number, readonly number[]>> = {
  1: [1],
  2: [2],
  3: [1, 2],
  4: [2, 2],
  5: [2, 1, 2],
  6: [2, 2, 2],
  7: [2, 3, 2],
  9: [3, 3, 3],
  10: [3, 4, 3],
  12: [2, 4, 4, 2],
  15: [1, 4, 5, 4, 1],
  20: [2, 5, 6, 5, 2],
};

/** The rows of a launcher in a round housing. Every other weapon has none. */
export function drumRows(style: ModuleStyle): readonly number[] | undefined {
  return isLauncherStyle(style)
    ? DRUM_ROWS[launcherOpenings(style)]
    : undefined;
}

/** From one tube of a round housing to the next, and from row to row, in
 * widths of a tube. */
export const DRUM_PITCH = 1.4;
export const DRUM_RISE = DRUM_PITCH * 0.9;

/** From the middle of a round housing to its farthest tube, middle to
 * middle, in widths of a tube. */
export function drumReach(rows: readonly number[]): number {
  const middle = (rows.length - 1) / 2;
  return Math.max(
    ...rows.map((n, i) =>
      Math.hypot(((n - 1) / 2) * DRUM_PITCH, (i - middle) * DRUM_RISE),
    ),
  );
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

function ownerExample(
  style: ModuleStyle,
  { kind, region }: Pick<ILayoutRequest['surface'], 'kind' | 'region'>,
): IOwnerExample | undefined {
  const { family, variant, rating } = parseStyle(style);
  return OWNER_EXAMPLES.find(
    (e) =>
      e.family === family &&
      e.variant === variant &&
      e.rating === rating &&
      e.region === region &&
      e.kinds.includes(kind),
  );
}

/** An explicit row or column rule also governs nonrectangular plates. */
export function prescribedPodGrid(
  style: ModuleStyle,
  region: BodyRegion,
): Pick<IOwnerExample, 'columns' | 'rows'> | undefined {
  return ownerExample(style, { kind: SurfaceKind.Face, region });
}

/** A measured bank fixes the columns. Include the centered short row. */
export function shortPodRows(
  openings: number,
  columns: number,
): number | undefined {
  return candidates(openings, SurfaceKind.Face).find(
    (g) => g.pattern === GridPattern.CentredShortLine && g.columns === columns,
  )?.rows;
}

/** A retained housing fixes the plate dimensions instead of the tube
 * pitch. Use the widest round bores that fit a complete rectangular grid,
 * respecting the same location-specific layouts as free-standing racks. */
export function podFaceGrid(
  style: ModuleStyle,
  region: BodyRegion,
  width: number,
  height: number,
): { readonly openings: number; readonly columns: number } {
  const openings = launcherOpenings(style);
  const example = prescribedPodGrid(style, region);
  if (example) return { openings, columns: example.columns };
  const grids = candidates(openings, SurfaceKind.Face).filter(
    (grid) => grid.pattern === GridPattern.Full,
  );
  const pitch = (grid: ICandidate) =>
    Math.min(width / grid.columns, height / grid.rows);
  const best = grids.reduce((a, b) => (pitch(b) > pitch(a) ? b : a));
  return { openings, columns: best.columns };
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
  const example = ownerExample(request.style, request.surface);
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
