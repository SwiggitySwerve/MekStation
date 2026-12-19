/** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import {
  MechPartGroup,
  MechPartMaterial,
  type IMechPart,
} from '../../../tabletop/mechKitParts';
import { archerStudy } from '../archer';
import { catapultStudy } from '../catapult';
import { bounds, getBox as get, section, top } from '../geometry.test-helpers';
import { riflemanStudy } from '../rifleman';
import { warhammerStudy } from '../warhammer';

type Study = (fittings?: boolean) => readonly IMechPart[];
type Box = ReturnType<typeof bounds>;

const overlap = (a: Box, b: Box, axis: number) =>
  Math.min(a.high[axis]!, b.high[axis]!) - Math.max(a.low[axis]!, b.low[axis]!);
const width = (b: Box, axis = 0) => b.high[axis]! - b.low[axis]!;

// Distinct outermost depths or heights across one face of the torso. Each
// extra value is another plate step the renderer can light separately.
function relief(parts: readonly IMechPart[], face: 'front' | 'back' | 'top') {
  const torso = get(parts, 'torso');
  const boxes = parts.map(bounds);
  const [u, v] = face === 'top' ? [0, 1] : [0, 2];
  const values = new Set<number>();
  for (let a = torso.low[u]!; a < torso.high[u]!; a++)
    for (let b = torso.low[v]!; b < torso.high[v]!; b++) {
      const hits = boxes.filter(
        (box) =>
          a >= box.low[u]! &&
          a < box.high[u]! &&
          b >= box.low[v]! &&
          b < box.high[v]!,
      );
      if (face === 'front')
        values.add(Math.max(...hits.map((h) => h.high[1]!)));
      if (face === 'back') values.add(Math.min(...hits.map((h) => h.low[1]!)));
      if (face === 'top') values.add(Math.max(...hits.map((h) => h.high[2]!)));
    }
  return values.size;
}

// Heights at which the outline seen along one axis changes shape.
function outlineSteps(parts: readonly IMechPart[], axis: 0 | 1) {
  let steps = 0;
  let last = '';
  for (let z = 0; z <= top(parts); z++) {
    const next = JSON.stringify(section(parts, axis, z));
    if (next !== last) steps++;
    last = next;
  }
  return steps;
}

// Strict local minima in the front width of one leg: recessed actuators
// between wider armour masses.
function necks(parts: readonly IMechPart[], hipLow: number) {
  const leg = parts.filter(
    (p) => p.group === MechPartGroup.Lower && bounds(p).low[0]! >= 0,
  );
  const runs: number[] = [];
  for (let z = 0; z < hipLow; z++) {
    const span = section(leg, 0, z).reduce(
      (sum, [lo, hi]) => sum + hi! - lo!,
      0,
    );
    if (runs[runs.length - 1] !== span) runs.push(span);
  }
  return runs.filter(
    (w, i) =>
      i > 0 && i < runs.length - 1 && runs[i - 1]! > w && runs[i + 1]! > w,
  ).length;
}

// Area of one face of a box that other parts touch from outside.
function cover(
  boxes: readonly Box[],
  host: Box,
  axis: number,
  side: 'low' | 'high',
) {
  const [u, v] = [0, 1, 2].filter((k) => k !== axis);
  const plane = side === 'low' ? host.low[axis]! : host.high[axis]!;
  // The ground carries a sole as well as any part does.
  if (axis === 2 && side === 'low' && plane === 0) return 1;
  let area = 0;
  for (const b of boxes) {
    if (b === host) continue;
    const meets =
      side === 'low' ? b.high[axis] === plane : b.low[axis] === plane;
    if (!meets) continue;
    const du = overlap(b, host, u!);
    const dv = overlap(b, host, v!);
    if (du > 0 && dv > 0) area += du * dv;
  }
  return area / (width(host, u) * width(host, v));
}

// Parts lying flat on one torso face, kept clear of its side edges, that
// together cover most of it. Rounding then softens the hull instead of a slab.
function shell(parts: readonly IMechPart[], axis: 1 | 2, side: 'low' | 'high') {
  const torso = get(parts, 'torso');
  const plane = side === 'low' ? torso.low[axis]! : torso.high[axis]!;
  const flush = parts
    .map(bounds)
    .filter(
      (b) =>
        (side === 'low' ? b.high[axis] === plane : b.low[axis] === plane) &&
        [0, 1, 2].every((k) => k === axis || overlap(b, torso, k) > 0),
    );
  const inset = flush.every(
    (b) => b.low[0]! > torso.low[0]! && b.high[0]! < torso.high[0]!,
  );
  return { inset, cover: cover(parts.map(bounds), torso, axis, side) };
}

const studies: ReadonlyArray<readonly [string, Study, boolean, RegExp]> = [
  ['rifleman', riflemanStudy, false, /^bore/],
  ['warhammer', warhammerStudy, false, /^(bore|coil|muzzle)/],
  ['catapult', catapultStudy, true, /^(array|port|jet-|nozzle-)/],
  ['archer', archerStudy, false, /^(array|port|jet-|nozzle-)/],
];

describe.each(studies)('%s support sculpt', (name, study, reverse, gear) => {
  const bare = study(false);
  const fitted = study(true);
  const part = (id: string) => get(bare, id);

  it('is built from many runs with a changing outline from the front and side', () => {
    expect(bare.length).toBeGreaterThanOrEqual(90);
    expect(outlineSteps(bare, 0)).toBeGreaterThanOrEqual(28);
    expect(outlineSteps(bare, 1)).toBeGreaterThanOrEqual(28);
  });

  it('steps the chest, back and roof armour in layered plates', () => {
    expect(relief(bare, 'front')).toBeGreaterThanOrEqual(4);
    expect(relief(bare, 'back')).toBeGreaterThanOrEqual(4);
    expect(relief(bare, 'top')).toBeGreaterThanOrEqual(4);
  });

  it('wraps the hull in inset contour shells that rounding can soften', () => {
    for (const [axis, side] of [
      [1, 'high'],
      [1, 'low'],
      [2, 'high'],
    ] as const) {
      const { inset, cover: covered } = shell(bare, axis, side);
      expect([axis, side, inset]).toEqual([axis, side, true]);
      expect(covered).toBeGreaterThanOrEqual(0.5);
    }
  });

  it('has no free-standing slats or fins, only backed contour plates', () => {
    const boxes = bare.map(bounds);
    const loose = boxes
      .filter((b) => {
        const { material } = b.part;
        if (
          material === MechPartMaterial.Eye ||
          material === MechPartMaterial.Glint
        )
          return false;
        const thin = [0, 1, 2].filter((k) => width(b, k) === 1);
        if (thin.length >= 2) return true;
        return thin.some(
          (k) =>
            Math.max(cover(boxes, b, k, 'low'), cover(boxes, b, k, 'high')) <
            0.5,
        );
      })
      .map((b) => b.part.id);
    expect(loose).toEqual([]);
  });

  it('builds sturdy joints at least two voxels thick', () => {
    const thin: string[] = [];
    for (const side of ['l', 'r'])
      for (const id of ['hip', 'joint', 'ankle', reverse ? 'pivot' : 'elbow']) {
        const joint = part(id + '-' + side);
        if ([0, 1, 2].some((k) => width(joint, k) < 2))
          thin.push(joint.part.id);
      }
    expect(thin).toEqual([]);
  });

  it('joins a separately sculpted upper body to the hips at a narrow waist', () => {
    const waist = part('waist');
    const torso = part('torso');
    expect(waist.part.group).toBe(MechPartGroup.Upper);
    expect(part('pelvis').part.group).toBe(MechPartGroup.Lower);
    expect(width(waist)).toBeLessThanOrEqual(width(torso) / 2);
    expect(width(waist)).toBeLessThan(width(part('pelvis')));
    expect(width(waist, 1)).toBeLessThan(width(torso, 1));
    const lowerTop = Math.max(
      ...bare
        .filter((p) => p.group === MechPartGroup.Lower)
        .map((p) => bounds(p).high[2]!),
    );
    expect(lowerTop).toBeLessThanOrEqual(waist.high[2]!);
  });

  it('articulates each leg at the hip, knee and ankle', () => {
    for (const side of ['l', 'r']) {
      for (const id of ['hip', 'thigh', 'joint', 'shin', 'ankle', 'foot'])
        part(id + '-' + side);
      const ankle = part('ankle-' + side);
      expect(width(ankle)).toBeLessThan(width(part('foot-' + side)));
      expect(width(ankle)).toBeLessThan(width(part('shin-' + side)));
    }
    expect(necks(bare, part('hip-r').low[2]!)).toBeGreaterThanOrEqual(2);
  });

  it('names anatomy the detail pass reads with the right knee direction', () => {
    const shins = bare.filter((p) => p.id.startsWith('shin-')).map((p) => p.id);
    expect(shins.sort()).toEqual(['shin-l', 'shin-r']);
    const heels = bare.some((p) => p.id === 'heel-l' || p.id === 'heel-r');
    expect(heels).toBe(reverse);
  });

  it('sets clear glass in a framed socket that reads at board scale', () => {
    const eye = part('eye');
    expect(eye.part.material).toBe(MechPartMaterial.Eye);
    expect(width(eye)).toBeGreaterThanOrEqual(4);
    const boxes = bare.map(bounds).filter((b) => b.part.id !== 'eye');
    const face = eye.high[1]!;
    const touching = (axis: 0 | 2, edge: 'low' | 'high') =>
      boxes.filter((b) => {
        const other = axis === 0 ? 2 : 0;
        const meets =
          edge === 'low'
            ? b.high[axis] === eye.low[axis]
            : b.low[axis] === eye.high[axis];
        return meets && overlap(b, eye, other) > 0 && overlap(b, eye, 1) > 0;
      });
    // A brow overhangs the glass; cheeks and a sill frame it at least flush.
    expect(touching(2, 'high').some((b) => b.high[1]! >= face + 1)).toBe(true);
    expect(touching(2, 'low').some((b) => b.high[1]! >= face)).toBe(true);
    expect(touching(0, 'low').some((b) => b.high[1]! >= face)).toBe(true);
    expect(touching(0, 'high').some((b) => b.high[1]! >= face)).toBe(true);
    // Only the painted glint may sit in front of the glass.
    const ahead = boxes.filter(
      (b) =>
        b.low[1]! >= face &&
        overlap(b, eye, 0) > 0 &&
        overlap(b, eye, 2) > 0 &&
        b.part.material !== MechPartMaterial.Glint,
    );
    expect(ahead.map((b) => b.part.id)).toEqual([]);
  });

  it('carries no single-voxel noise on the bare frame', () => {
    const specks = bare.filter(
      (p) =>
        p.material !== MechPartMaterial.Glint &&
        p.size[0] * p.size[1] * p.size[2] < 2,
    );
    expect(specks.map((p) => p.id)).toEqual([]);
  });

  it('adds weapons only as removable fittings and leaves the bare frame clean', () => {
    const added = fitted.filter((p) => !bare.some((q) => q.id === p.id));
    expect(added.length).toBeGreaterThan(0);
    expect(added.every((p) => gear.test(p.id))).toBe(true);
    expect(bare.some((p) => gear.test(p.id))).toBe(false);
    expect(fitted.filter((p) => !gear.test(p.id))).toEqual(bare);
    void name;
  });

  it('keeps an open arm face for each editable weapon mount', () => {
    for (const side of ['l', 'r']) {
      const host = bare.find((p) => p.id === 'housing-' + side)
        ? part('housing-' + side)
        : part('forearm-' + side);
      const blocked = bare
        .map(bounds)
        .filter(
          (b) =>
            b.part !== host.part &&
            b.low[1]! >= host.high[1]! &&
            overlap(b, host, 0) > 0 &&
            overlap(b, host, 2) > 0,
        );
      expect(blocked.map((b) => b.part.id)).toEqual([]);
    }
  });
});

// mountAnchors.ts raises one launcher on these named surfaces. The seat and
// its cap must stand clear of the bare frame at the coordinates the equipped
// model expects.
function seat(host: Box, width: number, height: number, depth: number) {
  const x = (host.low[0]! + host.high[0]!) / 2;
  const y = (host.low[1]! + host.high[1]!) / 2;
  const floor = host.high[2]!;
  return {
    x,
    z: floor + height / 2,
    low: [x - width / 2, y - depth / 2, floor],
    high: [x + width / 2, y + depth / 2, floor + height + (width >= 5 ? 1 : 0)],
  };
}

it.each([
  ['archer', archerStudy, 'saddle-rim', [8, 8, 8], 17, 49],
  ['catapult', catapultStudy, 'pod-rim', [7, 7, 11], 17.5, 41.5],
  ['warhammer', warhammerStudy, 'pauldron-ridge', [5, 5, 7], 19, 42.5],
] as const)(
  'raises the %s launcher seat clear of the frame at the expected centre',
  (_, study, host, [w, h, d], x, z) => {
    const bare = study(false);
    const sides = host === 'pauldron-ridge' ? ['r'] : ['l', 'r'];
    for (const side of sides) {
      const box = seat(get(bare, host + '-' + side), w, h, d);
      expect([Math.abs(box.x), box.z]).toEqual([x, z]);
      const cut = bare
        .map(bounds)
        .filter((b) =>
          [0, 1, 2].every(
            (i) =>
              Math.min(b.high[i]!, box.high[i]!) -
                Math.max(b.low[i]!, box.low[i]!) >
              0,
          ),
        );
      expect(cut.map((b) => b.part.id)).toEqual([]);
    }
  },
);
