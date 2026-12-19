/**
 * Sculpted armour for the assault and heavy studies. These measure the
 * occupied voxels, not part names or paint, so a renamed or recoloured slab
 * still fails: large flat planes, unarticulated limbs and plain faces.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import {
  MechPartGroup,
  MechPartMaterial,
  type IMechPart,
} from '../../../tabletop/mechKitParts';
import { awesomeStudy } from '../awesome';
import { battlemasterStudy } from '../battlemaster';
import { bounds, getBox as get } from '../geometry.test-helpers';
import { kingCrabStudy } from '../kingCrab';
import { thunderboltStudy } from '../thunderbolt';

type Cell = readonly [number, number, number];
const key = (c: readonly number[]) => c.join(',');

function voxels(parts: readonly IMechPart[]): Map<string, Cell> {
  const cells = new Map<string, Cell>();
  for (const part of parts) {
    const { low, high } = bounds(part);
    for (let x = low[0]!; x < high[0]!; x++)
      for (let y = low[1]!; y < high[1]!; y++)
        for (let z = low[2]!; z < high[2]!; z++)
          cells.set(key([x, y, z]), [x, y, z]);
  }
  return cells;
}

/** Flat, exposed, coplanar patches of voxel faces. A rounded renderer turns
 * narrow terraces into slopes, so a slab is a patch that holds a wide square
 * or covers a large area. Undersides are skipped: the board camera looks down.
 * Returns the widest square side and the largest patch area. */
function flatPatches(parts: readonly IMechPart[]) {
  const cells = voxels(parts);
  let side = 0;
  let area = 0;
  for (const normal of [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
  ]) {
    const axis = normal.findIndex((v) => v !== 0);
    const [u, v] = [0, 1, 2].filter((i) => i !== axis);
    const faces = new Set<string>();
    for (const [k, c] of cells)
      if (!cells.has(key(c.map((w, i) => w + normal[i]!)))) faces.add(k);
    const seen = new Set<string>();
    for (const start of faces) {
      if (seen.has(start)) continue;
      seen.add(start);
      const queue = [cells.get(start)!];
      const patch: Cell[] = [];
      while (queue.length) {
        const c = queue.pop()!;
        patch.push(c);
        for (const a of [u!, v!])
          for (const step of [-1, 1]) {
            const next = key(c.map((w, i) => (i === a ? w + step : w)));
            if (!faces.has(next) || seen.has(next)) continue;
            seen.add(next);
            queue.push(cells.get(next)!);
          }
      }
      area = Math.max(area, patch.length);
      // Largest all-flat square: a running minimum over a sorted grid.
      const grid = new Map(patch.map((c) => [c[u!] + ',' + c[v!], 0]));
      patch
        .map((c) => [c[u!], c[v!]] as const)
        .sort((p, q) => p[0] - q[0] || p[1] - q[1])
        .forEach(([i, j]) => {
          const at = (a: number, b: number) => grid.get(a + ',' + b) ?? 0;
          const n = 1 + Math.min(at(i - 1, j), at(i, j - 1), at(i - 1, j - 1));
          grid.set(i + ',' + j, n);
          side = Math.max(side, n);
        });
    }
  }
  return { side, area };
}

/** Joints read as waists: a valley in the limb's area per level that is
 * at most 70% of the smaller segment on either side of it. */
function waists(parts: readonly IMechPart[], keep: (x: number) => boolean) {
  const area: number[] = [];
  for (const [x, , z] of voxels(parts).values())
    if (keep(x)) area[z] = (area[z] ?? 0) + 1;
  // Collapse equal neighbouring levels, then test each valley's prominence.
  const runs = [...area]
    .map((a) => a ?? 0)
    .filter((a, z, all) => a > 0 && a !== all[z - 1]);
  const found: number[] = [];
  for (let i = 1; i < runs.length - 1; i++) {
    const a = runs[i]!;
    if (a >= runs[i - 1]! || a >= runs[i + 1]!) continue;
    let left = i - 1;
    while (left > 0 && runs[left - 1]! >= runs[left]!) left--;
    let right = i + 1;
    while (right < runs.length - 1 && runs[right + 1]! >= runs[right]!) right++;
    if (a <= 0.7 * Math.min(runs[left]!, runs[right]!)) found.push(a);
  }
  return found;
}

/** Distinct depths of the outermost surface across a window of columns. */
function relief(
  parts: readonly IMechPart[],
  axis: 0 | 1 | 2,
  sign: 1 | -1,
  inside: (c: Cell) => boolean,
): number {
  const outer = new Map<string, number>();
  for (const c of voxels(parts).values()) {
    if (!inside(c)) continue;
    const column = key(c.filter((_, i) => i !== axis));
    const depth = sign * c[axis];
    outer.set(column, Math.max(outer.get(column) ?? -Infinity, depth));
  }
  return new Set(outer.values()).size;
}

const { Upper, Lower } = MechPartGroup;
describe.each([
  ['king crab', kingCrabStudy],
  ['thunderbolt', thunderboltStudy],
  ['battlemaster', battlemasterStudy],
  ['awesome', awesomeStudy],
] as const)('%s sculpted armour', (_name, study) => {
  const parts = study(false);
  const upper = parts.filter((p) => p.group === Upper);
  const lower = parts.filter((p) => p.group === Lower);
  const torso = get(parts, 'torso');
  const [x0, y0, z0] = torso.low;
  const [x1, y1, z1] = torso.high;

  it('shapes every visible surface without a board-scale slab', () => {
    for (const model of [parts, study(true)]) {
      const { side, area } = flatPatches(model);
      expect(side).toBeLessThanOrEqual(6);
      expect(area).toBeLessThanOrEqual(120);
    }
  });

  it('curves the hull into the roof without overhanging shelves', () => {
    // Front outline of everything above mid-hull, clipped to the hull width.
    const rows = new Map<number, [number, number]>();
    for (const [x, , z] of voxels(upper).values()) {
      if (x < x0! || x >= x1! || z < Math.floor((z0! + z1!) / 2)) continue;
      const [lo, hi] = rows.get(z) ?? [x, x + 1];
      rows.set(z, [Math.min(lo, x), Math.max(hi, x + 1)]);
    }
    const spans = [...rows.keys()]
      .sort((a, b) => a - b)
      .map((z) => rows.get(z)![1] - rows.get(z)![0]);
    let narrowing = 0;
    for (let i = 1; i < spans.length; i++) {
      expect(spans[i]).toBeLessThanOrEqual(spans[i - 1]!);
      if (spans[i]! < spans[i - 1]!) narrowing++;
    }
    expect(narrowing).toBeGreaterThanOrEqual(3);
    expect(spans[spans.length - 1]).toBeLessThanOrEqual(0.5 * spans[0]!);
  });

  it('steps the front, rear, roof and both flanks through several depths', () => {
    const across = (c: Cell) => c[0] >= x0! && c[0] < x1!;
    const tall = (c: Cell) => c[2] >= z0! && c[2] < z1!;
    const deep = (c: Cell) => c[1] >= y0! && c[1] < y1!;
    expect(
      relief(upper, 1, 1, (c) => across(c) && tall(c)),
    ).toBeGreaterThanOrEqual(4);
    expect(
      relief(upper, 1, -1, (c) => across(c) && tall(c)),
    ).toBeGreaterThanOrEqual(4);
    expect(
      relief(upper, 2, 1, (c) => across(c) && deep(c)),
    ).toBeGreaterThanOrEqual(4);
    for (const sign of [1, -1] as const) {
      const flank = (c: Cell) =>
        deep(c) && tall(c) && (sign > 0 ? c[0] < x1! + 3 : c[0] >= x0! - 3);
      expect(relief(upper, 0, sign, flank)).toBeGreaterThanOrEqual(3);
    }
  });

  it.each([1, -1])('articulates ankle, knee and hip on the %i side', (sign) => {
    const side = (x: number) => (sign > 0 ? x >= 0 : x < 0);
    expect(waists(lower, side).length).toBeGreaterThanOrEqual(3);
  });

  it.each([1, -1])(
    'articulates the arm on the %i side below the shoulder',
    (sign) => {
      const outside = (x: number) => (sign > 0 ? x >= x1! : x < x0!);
      expect(waists(upper, outside).length).toBeGreaterThanOrEqual(2);
    },
  );

  it('frames the clear glass between a brow and a chin on a stepped face', () => {
    const eye = get(parts, 'eye');
    const head = get(parts, 'head');
    const cells = [...voxels(upper).values()].filter(
      (c) => c[0] >= eye.low[0]! && c[0] < eye.high[0]!,
    );
    const front = (inRow: (z: number) => boolean) =>
      Math.max(...cells.filter((c) => inRow(c[2])).map((c) => c[1] + 1));
    expect(
      front((z) => z >= eye.high[2]! && z < head.high[2]! + 2),
    ).toBeGreaterThanOrEqual(eye.high[1]!);
    expect(
      front((z) => z < eye.low[2]! && z >= head.low[2]!),
    ).toBeGreaterThanOrEqual(eye.high[1]!);
    const headWindow = (c: Cell) =>
      c[0] >= head.low[0]! &&
      c[0] < head.high[0]! &&
      c[2] >= head.low[2]! &&
      c[2] < head.high[2]!;
    expect(relief(upper, 1, 1, headWindow)).toBeGreaterThanOrEqual(3);
    // The glass stays clear from straight ahead; only a glint sits on it.
    for (const model of [parts, study(true)]) {
      const solid = voxels(
        model.filter((p) => p.material !== MechPartMaterial.Glint),
      );
      let open = 0;
      let total = 0;
      for (let x = eye.low[0]!; x < eye.high[0]!; x++)
        for (let z = eye.low[2]!; z < eye.high[2]!; z++) {
          total++;
          const blocked = [...solid.values()].some(
            (c) => c[0] === x && c[2] === z && c[1] >= eye.high[1]!,
          );
          if (!blocked) open++;
        }
      expect(open / total).toBeGreaterThanOrEqual(0.75);
    }
  });
});
