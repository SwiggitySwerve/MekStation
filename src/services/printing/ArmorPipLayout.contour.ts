/**
 * Geometry of the original default biped artwork, in each pip group's coordinates.
 * @spec openspec/specs/record-sheet-export/spec.md
 * mm-data 50f7efef0c9f775b0258f8283525ed4f906e1985
 * templates_us/mek_biped_default.svg:2901-2938,6041-6200 and
 * templates_iso/mek_biped_default.svg:2903-2956,6050-6209.
 */
import { SVGPathData } from 'svg-pathdata';

interface IPoint {
  x: number;
  y: number;
}
interface IOutline {
  points: IPoint[];
  halfStroke: number;
  outside: boolean;
}
type Matrix = [number, number, number, number, number, number];

// The sheet is still detached. Its page-wide transforms cancel out, leaving
// just the translate or matrix on each ancestor below the common parent.
function transforms(node: Element) {
  const result: Matrix[] = [];
  for (let e: Element | null = node; e; e = e.parentElement) {
    const transform = e.getAttribute('transform');
    if (!transform) continue;
    const match = /^(translate|matrix)\s*\(([^)]+)\)$/.exec(transform.trim());
    if (!match) throw Error('Unexpected biped transform');
    const values = match[2]
      .trim()
      .split(/[,\s]+/)
      .map(Number);
    const [a, b = 0, c, d, x, y] = values;
    if (!values.every(Number.isFinite)) throw Error('Invalid biped transform');
    if (match[1] === 'translate' && values.length <= 2)
      result.push([1, 0, 0, 1, a, b]);
    else if (match[1] === 'matrix' && values.length === 6 && a * d !== b * c)
      result.push([a, b, c, d, x, y]);
    else throw Error('Invalid biped matrix');
  }
  return result;
}

const midpoint = (a: IPoint, b: IPoint) => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
});
/** Approximate cubic edges to a hundredth of a local sheet unit. */
function flatten(
  points: IPoint[],
  a: IPoint,
  b: IPoint,
  c: IPoint,
  d: IPoint,
  depth = 0,
) {
  const dx = d.x - a.x,
    dy = d.y - a.y;
  const bend = (p: IPoint) => Math.abs(dx * (p.y - a.y) - dy * (p.x - a.x));
  if (Math.max(bend(b), bend(c)) <= 0.01 * Math.hypot(dx, dy)) {
    points.push(d);
    return;
  }
  if (depth >= 12) throw Error('Biped curve is too complex');
  const ab = midpoint(a, b),
    bc = midpoint(b, c),
    cd = midpoint(c, d);
  const left = midpoint(ab, bc),
    right = midpoint(bc, cd),
    mid = midpoint(left, right);
  flatten(points, a, ab, left, mid, depth + 1);
  flatten(points, mid, right, cd, d, depth + 1);
}

function outline(group: Element, id: string, outside = false): IOutline {
  const doc = group.ownerDocument;
  // The polygons named armorLA and armorRA are the optional shields.
  const fill =
    id === 'armorLA'
      ? doc.getElementById('armorDiagramLAFill')?.querySelector('path')
      : id === 'armorRA'
        ? doc.getElementById('armorDiagramFillRA')?.querySelector('path')
        : doc.getElementById(id);
  const stroke = fill?.parentElement?.nextElementSibling?.querySelector('path');
  const width = Number(
    stroke
      ?.getAttribute('style')
      ?.match(/(?:^|;)\s*stroke-width\s*:\s*([^;]+)/)?.[1] ??
      stroke?.getAttribute('stroke-width'),
  );
  if (fill?.localName !== 'path' || !Number.isFinite(width) || width <= 0)
    throw Error('Missing outline for ' + id);
  const path = new SVGPathData(fill.getAttribute('d') ?? '')
    .toAbs()
    .normalizeHVZ()
    .normalizeST()
    .qtToC()
    .aToC();
  for (const matrix of transforms(fill)) path.matrix(...matrix);
  for (const [a, b, c, d, x, y] of transforms(group).reverse()) {
    const det = a * d - b * c;
    path.matrix(
      d / det,
      -b / det,
      -c / det,
      a / det,
      (c * y - d * x) / det,
      (b * x - a * y) / det,
    );
  }
  const points: IPoint[] = [];
  for (const cmd of path.commands) {
    if (cmd.type === SVGPathData.MOVE_TO && points.length)
      throw Error('Compound biped path');
    if (cmd.type === SVGPathData.MOVE_TO || cmd.type === SVGPathData.LINE_TO)
      points.push(cmd);
    else if (cmd.type === SVGPathData.CURVE_TO && points.length)
      flatten(
        points,
        points[points.length - 1],
        { x: cmd.x1, y: cmd.y1 },
        { x: cmd.x2, y: cmd.y2 },
        cmd,
      );
    else throw Error('Unsupported biped path');
  }
  if (points.length < 3) throw Error('Empty biped outline');
  return { points, halfStroke: width / 2, outside };
}

/** Equal left and right counts share a safe width before their mirrored transforms. */
export function bipedOutlines(group: Element): IOutline[] {
  const doc = group.ownerDocument;
  if (!doc.getElementById('armor_diagram_biped')) return [];
  const id = group.id.replace('Pips', '').replace('_SH', '');
  const shapes = [outline(group, id)];
  const opposite = group.id.replace(/Pips([LR])/, (_, side) =>
    side === 'L' ? 'PipsR' : 'PipsL',
  );
  if (opposite !== group.id) {
    const other = doc.getElementById(opposite);
    if (!other) throw Error('Missing opposite biped region');
    shapes.push(outline(other, opposite.replace('Pips', '')));
  }
  // The head is painted over the center torso after its rectangular top edge.
  if (id === 'armorCT') shapes.push(outline(group, 'armorHD', true));
  return shapes;
}

/** Only retain edges that can intersect a disk on this scan line. */
export function rowAllows(
  shapes: IOutline[],
  y: number,
  radius: number,
): (x: number) => boolean {
  const tests = shapes.map(({ points, halfStroke, outside }) => {
    const r = radius + halfStroke;
    const cuts: number[] = [];
    const nearby: {
      x: number;
      dy0: number;
      dx: number;
      dy: number;
      len: number;
    }[] = [];
    for (let i = 0; i < points.length; i++) {
      const a = points[i],
        b = points[(i + 1) % points.length];
      if (y < Math.min(a.y, b.y) - r || y > Math.max(a.y, b.y) + r) continue;
      const dx = b.x - a.x,
        dy = b.y - a.y;
      const len = dx * dx + dy * dy;
      if (!len) continue;
      const startAbove = a.y > y;
      const endAbove = b.y > y;
      if (startAbove !== endAbove) cuts.push(a.x + ((y - a.y) * dx) / dy);
      nearby.push({ x: a.x, dy0: y - a.y, dx, dy, len });
    }
    return (x: number) => {
      let inShape = false;
      for (const cut of cuts) if (x < cut) inShape = !inShape;
      if (inShape === outside) return false;
      for (const edge of nearby) {
        const { dx, dy, dy0, len } = edge;
        const dx0 = x - edge.x;
        const t = Math.max(0, Math.min(1, (dx0 * dx + dy0 * dy) / len));
        if ((dx0 - t * dx) ** 2 + (dy0 - t * dy) ** 2 < r * r) return false;
      }
      return true;
    };
  });
  return (x: number) => tests.every((test) => test(x));
}
