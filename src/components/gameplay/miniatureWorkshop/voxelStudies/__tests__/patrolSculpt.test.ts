/**
 * Solid, articulated patrol frames. Each bare frame is built from one solid
 * per mass, so a renderer can round every assembly; only a hull-scale mass
 * steps in. Limbs stay at least three voxels thick and break at strong
 * joints, ivory stays on the cockpit, bulk follows tonnage, and no two
 * frames share a silhouette. Measured on the voxel grid, not on names.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import {
  MechPartGroup,
  MechPartMaterial,
  type IMechPart,
} from '../../../tabletop/mechKitParts';
import { bounds } from '../geometry.test-helpers';
import { griffinStudy } from '../griffin';
import { phoenixHawkStudy } from '../phoenixHawk';
import { shadowHawkStudy } from '../shadowHawk';
import { wolverineStudy } from '../wolverine';

type Cell = readonly [number, number, number];
const key = (c: readonly number[]) => c.join(',');

/** Every unit cell of every box. */
function voxels(parts: readonly IMechPart[]): Cell[] {
  const out: Cell[] = [];
  for (const part of parts) {
    const { low, high } = bounds(part);
    for (let x = low[0]!; x < high[0]!; x++)
      for (let y = low[1]!; y < high[1]!; y++)
        for (let z = low[2]!; z < high[2]!; z++) out.push([x, y, z]);
  }
  return out;
}

const AXES = [0, 1, 2] as const;
const step = (c: Cell, axis: number, d: number): Cell =>
  c.map((v, i) => (i === axis ? v + d : v)) as unknown as Cell;

/** Part volume in voxels. */
const volume = (p: IMechPart) => p.size[0]! * p.size[1]! * p.size[2]!;

/**
 * A bead is a one-voxel skin laid flat on its own paint: a whole broad face
 * covered by same-material parts. It reads as a sliver once each assembly is
 * rounded. Steps of at least HULL_STEP cells are hull-scale and allowed.
 */
const HULL_STEP = 40;
function beads(parts: readonly IMechPart[]): string[] {
  const boxes = parts.map((p) => ({ p, ...bounds(p) }));
  return boxes
    .filter(({ p, low, high }) => {
      if (
        p.material === MechPartMaterial.Eye ||
        p.material === MechPartMaterial.Glint
      )
        return false;
      const thin = AXES.find((a) => high[a]! - low[a]! === 1);
      if (thin === undefined) return false;
      const [u, w] = AXES.filter((a) => a !== thin);
      const area = (high[u!]! - low[u!]!) * (high[w!]! - low[w!]!);
      if (area >= HULL_STEP) return false;
      return [low[thin]!, high[thin]!].some((plane) => {
        let covered = 0;
        for (const o of boxes) {
          if (o.p === p || o.p.material !== p.material) continue;
          if (o.low[thin] !== plane && o.high[thin] !== plane) continue;
          const du =
            Math.min(high[u!]!, o.high[u!]!) - Math.max(low[u!]!, o.low[u!]!);
          const dw =
            Math.min(high[w!]!, o.high[w!]!) - Math.max(low[w!]!, o.low[w!]!);
          if (du > 0 && dw > 0) covered += du * dw;
        }
        return covered >= area;
      });
    })
    .map(({ p }) => p.id);
}

/** Cells exposed on both sides along some axis: one-voxel shelves and fins. */
function fins(parts: readonly IMechPart[]): number {
  const cells = voxels(parts);
  const solid = new Set(cells.map(key));
  const thin = cells.filter((c) =>
    AXES.some(
      (a) => !solid.has(key(step(c, a, 1))) && !solid.has(key(step(c, a, -1))),
    ),
  );
  return thin.length / cells.length;
}

/** Width of a limb run, row by row up the figure. */
function profile(
  cells: readonly Cell[],
  axis: 0 | 1,
  pick: (c: Cell) => boolean,
): Map<number, number> {
  const rows = new Map<number, [number, number]>();
  for (const c of cells) {
    if (!pick(c)) continue;
    const r = rows.get(c[2]);
    const w = c[axis];
    rows.set(c[2], r ? [Math.min(r[0], w), Math.max(r[1], w + 1)] : [w, w + 1]);
  }
  return new Map([...rows].map(([z, [lo, hi]]) => [z, hi - lo]));
}

/** Narrowings: a run of rows strictly narrower than the rows either side. */
function joints(widths: Map<number, number>): number {
  const w = [...widths.keys()].sort((a, b) => a - b).map((z) => widths.get(z)!);
  let count = 0;
  for (let i = 1; i < w.length - 1; i++) {
    if (w[i]! >= w[i - 1]!) continue;
    let j = i;
    while (j + 1 < w.length && w[j + 1] === w[i]) j++;
    if (j + 1 < w.length && w[j + 1]! > w[i]!) count++;
    i = j;
  }
  return count;
}

/** Shared fraction of two outlines seen along one axis. */
function likeness(
  a: readonly IMechPart[],
  b: readonly IMechPart[],
  axis: 0 | 1,
) {
  const mask = (parts: readonly IMechPart[]) =>
    new Set(voxels(parts).map((c) => (axis === 1 ? c[0] : c[1]) + ',' + c[2]));
  const [ma, mb] = [mask(a), mask(b)];
  let shared = 0;
  for (const k of ma) if (mb.has(k)) shared++;
  return shared / (ma.size + mb.size - shared);
}

const frames = [
  ['phoenix hawk', phoenixHawkStudy(false)],
  ['shadow hawk', shadowHawkStudy(false)],
  ['griffin', griffinStudy(false)],
  ['wolverine', wolverineStudy(false)],
] as const;

const box = (parts: readonly IMechPart[], id: string) =>
  bounds(parts.find((p) => p.id === id)!);

/** Segments that carry a limb; plates and kneecaps are excluded. */
const LIMB = [
  'foot',
  'ankle',
  'shin',
  'joint',
  'thigh',
  'bicep',
  'elbow',
  'forearm',
  'wrist',
  'hand',
];

describe.each(frames)('%s build', (_name, frame) => {
  const lower = voxels(frame.filter((p) => p.group === MechPartGroup.Lower));
  const upper = voxels(frame.filter((p) => p.group === MechPartGroup.Upper));

  it('builds each mass as one solid, with no slivers on its own paint', () => {
    expect(beads(frame)).toEqual([]);
  });

  it('keeps the surface free of thin shelves and fins', () => {
    expect(fins(frame)).toBeLessThanOrEqual(0.01);
  });

  it('keeps every limb segment at least three voxels thick', () => {
    const thin = LIMB.map((id) => frame.find((p) => p.id === id + '-r'))
      .filter(
        (p): p is IMechPart => !!p && Math.min(p.size[0]!, p.size[1]!) < 3,
      )
      .map((p) => p.id);
    expect(thin).toEqual([]);
  });

  it('breaks each leg at the ankle and knee, front and side', () => {
    const hip = box(frame, 'pelvis').low[2]!;
    const leg = (c: Cell) => c[0] >= 0 && c[2] < hip;
    expect(joints(profile(lower, 0, leg))).toBeGreaterThanOrEqual(2);
    expect(joints(profile(lower, 1, leg))).toBeGreaterThanOrEqual(2);
  });

  it('breaks each arm at the elbow and wrist', () => {
    const edge = box(frame, 'torso').high[0]!;
    expect(
      joints(profile(upper, 0, (c) => c[0] >= edge)),
    ).toBeGreaterThanOrEqual(2);
  });

  it('keeps ivory on the cockpit', () => {
    const head = box(frame, 'head');
    const stray = frame
      .filter((p) => p.material === MechPartMaterial.Helmet)
      .filter((p) => {
        const { low, high } = bounds(p);
        return (
          low[0]! < head.low[0]! ||
          high[0]! > head.high[0]! ||
          low[2]! < head.low[2]!
        );
      })
      .map((p) => p.id);
    expect(stray).toEqual([]);
  });

  it('builds from solid masses, not scattered single voxels', () => {
    const specks = frame.filter((p) => volume(p) < 2);
    expect(specks.map((p) => p.id)).toEqual(['glint']);
  });
});

const study = (name: string) => frames.find(([n]) => n === name)![1];
const part = (name: string, id: string) =>
  study(name).find((p) => p.id === id)!;
const bulk = (name: string) =>
  study(name).reduce((sum, p) => sum + volume(p), 0);

describe('patrol proportions', () => {
  it('scales bulk with tonnage: three 55-ton frames together, the 45-ton Phoenix Hawk lighter', () => {
    const heavy = ['shadow hawk', 'griffin', 'wolverine'].map(bulk);
    const mean = heavy.reduce((a, b) => a + b, 0) / heavy.length;
    for (const v of heavy)
      expect(Math.abs(v - mean) / mean).toBeLessThanOrEqual(0.2);
    expect(bulk('phoenix hawk')).toBeLessThanOrEqual(0.9 * Math.min(...heavy));
  });

  it('armours the Phoenix Hawk pack and ends each nacelle in a dark bell', () => {
    expect(part('phoenix hawk', 'pack').material).toBe(MechPartMaterial.Armor);
    const nacelle = box(study('phoenix hawk'), 'nacelle-r');
    expect(part('phoenix hawk', 'nacelle-r').material).toBe(
      MechPartMaterial.Armor,
    );
    const bell = study('phoenix hawk').find((p) => {
      const { low, high } = bounds(p);
      return (
        high[2] === nacelle.low[2] &&
        low[0]! >= nacelle.low[0]! &&
        high[0]! <= nacelle.high[0]! &&
        low[1]! >= nacelle.low[1]! &&
        high[1]! <= nacelle.high[1]!
      );
    });
    expect([MechPartMaterial.Frame, MechPartMaterial.Weapon]).toContain(
      bell?.material,
    );
  });

  it('seats the Shadow Hawk launchers on heavy raised shoulders', () => {
    const pad = box(study('shadow hawk'), 'pad-r');
    expect(
      volume(part('shadow hawk', 'shoulder-r')) +
        volume(part('shadow hawk', 'pad-r')),
    ).toBeGreaterThanOrEqual(500);
    expect(pad.high[2]! - pad.low[2]!).toBeGreaterThanOrEqual(2);
    expect(
      pad.high[2]! - box(study('shadow hawk'), 'torso').high[2]!,
    ).toBeGreaterThanOrEqual(2);
  });

  it('broadens the Griffin chest', () => {
    expect(part('griffin', 'torso').size[0]).toBeGreaterThanOrEqual(22);
  });

  it('keeps the Wolverine shoulders slender beside the drum', () => {
    const s = part('wolverine', 'shoulder-r');
    expect(s.size[0]! * s.size[1]!).toBeLessThanOrEqual(75);
  });
});

describe('four distinct patrol silhouettes', () => {
  it.each(
    frames.flatMap(([a, fa], i) =>
      frames.slice(i + 1).map(([b, fb]) => [a, b, fa, fb] as const),
    ),
  )('%s and %s differ from the front and side', (_a, _b, fa, fb) => {
    expect(likeness(fa, fb, 1)).toBeLessThanOrEqual(0.6);
    expect(likeness(fa, fb, 0)).toBeLessThanOrEqual(0.6);
  });
});
