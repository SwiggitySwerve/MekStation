/**
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { BoxGeometry, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  applyFrame,
  frameErrors,
  type IFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import type { ICandidate } from '../gallery/stripCandidates';

import { barrelAxis, barrelSupport } from '../gallery/barrelAxis';
import { supported } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';

type Shape =
  | 'shell'
  | 'trim'
  | 'collar'
  | 'longCollar'
  | 'crookedCollar'
  | 'vent'
  | 'slotted'
  | 'offsetSlots'
  | 'lens'
  | 'offsetLens'
  | 'chippedLip'
  | 'offsetLip'
  | 'slantedBevel'
  | 'unevenBevel'
  | 'faceted'
  | 'facetedFlat'
  | 'shortTube'
  | 'offsetTube'
  | 'closedTube'
  | 'roundNozzle'
  | 'offsetNozzle'
  | 'flatNozzle'
  | 'bentNozzle'
  | 'fin'
  | 'buried'
  | 'box'
  | 'uneven'
  | 'outlier'
  | 'taper'
  | 'taperBox'
  | 'lopsided'
  | 'flat'
  | 'oblique'
  | 'bent'
  | 'gap'
  | 'spike'
  | 'post';

/** A recessed, elliptical tube. For a separate part the mounting face is
 * perpendicular to the bore. A fused barrel instead crosses a world Y cut. */
function fixture(
  splay: number,
  pitch: number,
  sign: number,
  shape: Shape = 'shell',
) {
  const forward = new Vector3(splay, sign, pitch).normalize();
  const frame: IFrame = {
    origin: [-4, sign * 5, 13],
    forward: forward.toArray(),
    up: new Vector3(0, 0, 1).projectOnPlane(forward).normalize().toArray(),
    scale: 1,
  };
  const surface = (points: number[], indices: number[]): IMiniatureSurface => {
    const world = new Float32Array(points.length);
    for (let k = 0; k < points.length; k += 3)
      world.set(
        applyFrame(frame, [points[k], points[k + 1], points[k + 2]]),
        k,
      );
    return {
      group: G.Upper,
      material: M.Armor,
      positions: world,
      indices: Uint32Array.from(indices),
      normals: new Float32Array(points.length),
    };
  };
  const points: number[] = [],
    faces: number[] = [];
  const count = 24;
  const faceted = shape === 'faceted' || shape === 'facetedFlat';
  const tube = shape.endsWith('Tube');
  const nozzle = shape.endsWith('Nozzle');
  const tapered = shape === 'taper' || shape === 'taperBox';
  const chipped = shape.endsWith('Lip');
  const bevel = shape.endsWith('Bevel');
  function ring(y: number, radius: number, dx = 0, zScale = 1) {
    const first = points.length / 3;
    for (let j = 0; j < count; j++) {
      // Lose part of one side around each ring. The chord pulls the
      // projected midpoint away from the actual center of the barrel.
      const gap = bevel
        ? (0.24 - 0.008 * y) * Math.PI
        : faceted
          ? (0.18 - 0.005 * y) * Math.PI
          : 0;
      const a =
        gap +
        ((2 * Math.PI - 2 * gap) * j) / (faceted || bevel ? count - 1 : count);
      const scaled = nozzle
        ? radius * Math.max(0.59, 1 - Math.max(0, y - 0.6) * 0.097)
        : tapered
          ? radius * (1 - 0.02 * y)
          : radius;
      const r =
        shape === 'box' || shape === 'taperBox'
          ? scaled / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)))
          : scaled;
      const x = dx + r * Math.cos(a);
      let depth = y;
      // One protruding tooth leaves the usual nose slice on one side.
      if (tube && y === 7.5 && j === 0) depth += 0.13;
      if (shape === 'oblique' && y === 7.5) depth += 0.025 * x;
      if (tapered && y === 7.5 && j !== 0) depth -= 0.2;
      if (
        y === 7.5 &&
        j === 0 &&
        radius === 1 &&
        (shape === 'uneven' || shape === 'outlier')
      )
        depth += shape === 'uneven' ? 0.2 : 0.5;
      points.push(
        x,
        depth,
        (faceted || tube || nozzle || bevel ? 1 : 0.8) *
          zScale *
          r *
          Math.sin(a),
      );
      if (!first) continue;
      const a0 = first - count + j,
        a1 = first - count + ((j + 1) % count);
      faces.push(a0, a0 + count, a1 + count, a0, a1 + count, a1);
    }
  }
  if (shape === 'trim') {
    ring(-2, 2.5);
    ring(-1, 2.5);
  }
  if (shape.endsWith('Collar')) {
    const offset = shape === 'crookedCollar' ? 0.23 : 0.06;
    ring(-1, 1.2, offset);
    ring(1.95, 1.2, offset);
    ring(2.1, 1);
  } else {
    ring(shape === 'gap' ? 0.12 : -1, shape === 'collar' ? 1.35 : 1);
    if (shape === 'collar') ring(1.35, 1.35);
    if (nozzle) ring(0.6, 1, shape === 'offsetNozzle' ? 0.11 : 0);
    ring(1.5, 1);
  }
  if (shape === 'fin' || shape === 'lopsided') {
    ring(2.1, 1);
    ring(2.3, 1, 0, 1.4);
    ring(3.75, 1, shape === 'lopsided' ? 0.35 : 0, 1.4);
    ring(4.4, 1, 0, 1.4);
    ring(4.6, 1);
  } else ring(3.75, 1, shape === 'bent' ? 0.65 : 0);
  if (shape === 'vent') {
    ring(3.85, 0.75, 0.06);
    ring(4.3, 0.75, 0.06);
    ring(4.45, 1);
  }
  if (shape === 'slotted' || shape === 'offsetSlots') {
    for (const y of [4.125, 4.875]) {
      const shift = shape === 'offsetSlots' ? 0.24 : 0;
      ring(y - 0.2, 1);
      ring(y - 0.1, 1, shift, 0.78);
      ring(y + 0.1, 1, shift, 0.78);
      ring(y + 0.2, 1);
    }
  }
  ring(5.75, 1);
  if (shape === 'bentNozzle') ring(6.5, 1, 0.24);
  if (faceted) ring(7.1, 1);
  if (shape === 'buried') ring(7.28, 1);
  if (bevel) {
    ring(7.17, 1, shape === 'unevenBevel' ? 0.02 : 0);
    ring(7.5, 0.72);
  } else if (chipped) {
    ring(7.2, 1);
    ring(7.5, 0.8, 0.17);
  } else ring(7.5, shape === 'spike' ? 0.01 : shape === 'buried' ? 0.8 : 1);
  if (
    shape === 'flat' ||
    shape === 'flatNozzle' ||
    shape === 'facetedFlat' ||
    shape === 'oblique' ||
    shape === 'spike' ||
    shape === 'box' ||
    shape === 'uneven' ||
    shape === 'outlier'
  )
    ring(7.5, 0);
  else if (bevel) {
    ring(7.5, 0.58);
    ring(7.23, 0.58);
    ring(7.23, 0);
  } else if (chipped) {
    const shift = shape === 'offsetLip' ? 0.17 : 0;
    ring(7.5, 0.46, shift);
    ring(7.2, 0.46, shift);
    ring(7.2, 0, shift);
  } else if (tube) {
    ring(7.49, 0.32);
    ring(5.3, 0.32, shape === 'offsetTube' ? 0.11 : 0);
    if (shape === 'closedTube') ring(7.25, 0);
  } else if (tapered) {
    ring(7.25, 0.55);
    ring(7.2, 0);
  } else if (shape === 'lens' || shape === 'offsetLens') {
    // An outer annulus is flush with the middle of the convex lens.
    ring(7.5, 0.55);
    ring(7.36, 0.55);
    ring(7.36, 0.5);
    ring(7.5, 0.28, shape === 'offsetLens' ? 0.25 : 0);
    ring(7.5, 0);
  } else {
    ring(7.5, 0.55);
    ring(6.9, 0.55);
    ring(6.9, 0);
  }
  const surfaces = [surface(points, faces)];
  if (shape !== 'trim') {
    const support = (
      shape === 'post' ? new BoxGeometry(0.4, 2, 0.4) : new BoxGeometry(8, 2, 7)
    ).translate(0, shape === 'buried' ? 6.05 : tube ? 1.5 : -1, 0);
    surfaces.push(
      surface(
        Array.from(support.getAttribute('position').array),
        Array.from(support.index!.array),
      ),
    );
  }
  const mesh = stripMesh(surfaces, G.Upper);
  const { lo, hi } = mesh.shells[0];
  const [x, y, z] = frame.origin;
  const candidate: ICandidate =
    shape === 'trim'
      ? {
          shell: 0,
          kind: 'trim',
          lo,
          hi,
          ring: { lo: [x - 1.1, y, z - 0.9], hi: [x + 1.1, y, z + 0.9] },
          center: frame.origin,
          width: 2.2,
          height: 1.8,
          reach: (sign === 1 ? hi[1] : -lo[1]) - sign * y,
        }
      : supported(mesh, { shell: 0, kind: 'shell', lo, hi }, sign, 40)!;
  return { mesh, candidate, frame };
}
const vector = (p: readonly number[]) => new Vector3().fromArray(p);

/** A simplified cylinder retains its rings but loses most of the bevel.
 * The surviving tip vertices are deliberately all on one side. */
function simplified(count: number, shift = 0, lip = 0.72, sign = 1, sides = 8) {
  const positions: number[] = [],
    indices: number[] = [];
  for (const depth of [-0.5, 7.1])
    for (let i = 0; i < sides; i++) {
      const a = (2 * Math.PI * i) / sides;
      positions.push(
        sign * Math.cos(a) + (depth < 0 ? shift : 0),
        sign * depth,
        Math.sin(a),
      );
    }
  for (let i = 0; i < count; i++) {
    const a = (2 * Math.PI * i) / sides;
    positions.push(sign * lip * Math.cos(a), sign * 7.5, lip * Math.sin(a));
  }
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    indices.push(i, i + sides, j, j, i + sides, j + sides);
    const a = 2 * sides + Math.min(i, count - 1);
    const b = 2 * sides + Math.min(j, count - 1);
    indices.push(i + sides, a, j + sides);
    if (a !== b) indices.push(a, b, j + sides);
  }
  if (count === 3) indices.push(2 * sides, 2 * sides + 1, 2 * sides + 2);
  const support = new BoxGeometry(8, 2, 7).translate(0, -sign, 0);
  const part = (positions: ArrayLike<number>, indices: ArrayLike<number>) => ({
    positions: Float32Array.from(positions),
    indices: Uint32Array.from(indices),
    normals: new Float32Array(positions.length),
    group: G.Upper,
    material: M.Armor,
  });
  const mesh = stripMesh(
    [
      part(positions, indices),
      part(support.getAttribute('position').array, support.index!.array),
    ],
    G.Upper,
  );
  const { lo, hi } = mesh.shells[0];
  const candidate = supported(
    mesh,
    { shell: 0, kind: 'shell', lo, hi },
    sign,
    40,
  )!;
  return { mesh, candidate };
}

describe('barrelAxis', () => {
  it.each([1, -1])(
    'measures a tilted bevel from two circular end planes facing %s',
    (sign) => {
      const { mesh, candidate, frame } = fixture(
        -0.1,
        0.06,
        sign,
        'slantedBevel',
      );
      const result = barrelAxis(mesh, candidate, sign)!;
      expect(result).toBeDefined();
      expect(frameErrors(result.frame)).toEqual([]);
      expect(
        vector(result.frame.origin).distanceTo(
          vector(applyFrame(frame, [0, 7.5, 0])),
        ),
      ).toBeLessThan(0.001);
      expect(
        vector(result.frame.forward).distanceTo(vector(frame.forward)),
      ).toBeLessThan(0.001);
      expect(result.width).toBeCloseTo(2, 3);
      expect(result.height).toBeCloseTo(2, 3);
      const skewed = fixture(-0.1, 0.06, sign, 'unevenBevel');
      const original = barrelAxis(skewed.mesh, skewed.candidate, sign)!;
      expect(original.width).toBeLessThan(1.96);
    },
  );
  it.each([1, -1])(
    'fits the barrel ahead of a long collar while checking the whole line facing %s',
    (sign) => {
      const { mesh, candidate, frame } = fixture(0, 0, sign, 'longCollar');
      const result = barrelAxis(mesh, candidate, sign)!;
      expect(result).toBeDefined();
      expect(frameErrors(result.frame)).toEqual([]);
      expect(
        vector(result.frame.origin).distanceTo(
          vector(applyFrame(frame, [0, 7.5, 0])),
        ),
      ).toBeLessThan(0.01);
      expect(result.width).toBeCloseTo(2, 2);
      expect(result.height).toBeCloseTo(1.6, 2);
      expect(result.reach).toBeCloseTo(7.5, 2);
      const skewed = fixture(0, 0, sign, 'crookedCollar');
      expect(barrelAxis(skewed.mesh, skewed.candidate, sign)).toBeUndefined();
    },
  );
  it.each([1, -1])(
    'uses a centered recessed bore behind a chipped lip facing %s',
    (sign) => {
      const { mesh, candidate, frame } = fixture(
        0.03,
        -0.17,
        sign,
        'chippedLip',
      );
      const result = barrelAxis(mesh, candidate, sign)!;
      expect(result).toBeDefined();
      expect(frameErrors(result.frame)).toEqual([]);
      expect(
        vector(result.frame.origin).distanceTo(
          vector(applyFrame(frame, [0, 7.5, 0])),
        ),
      ).toBeLessThan(0.01);
      expect(result.reach).toBeCloseTo(7.5, 2);
      const offset = fixture(0.03, -0.17, sign, 'offsetLip');
      const original = barrelAxis(offset.mesh, offset.candidate, sign)!;
      expect(original).toBeDefined();
      expect(
        vector(original.frame.origin).distanceTo(
          vector(applyFrame(frame, [0, 7.5, 0])),
        ),
      ).toBeGreaterThan(0.1);
    },
  );
  it.each([1, -1])(
    'requires a recessed end and aligned circles on a narrowing shaft facing %s',
    (sign) => {
      const { mesh, candidate, frame } = fixture(0, 0, sign, 'roundNozzle');
      const result = barrelAxis(mesh, candidate, sign)!;
      expect(result).toBeDefined();
      expect(frameErrors(result.frame)).toEqual([]);
      expect(
        vector(result.frame.origin).distanceTo(
          vector(applyFrame(frame, [0, 7.5, 0])),
        ),
      ).toBeLessThan(1e-4);
      expect(result.reach).toBeCloseTo(7.5, 4);
      for (const shape of [
        'offsetNozzle',
        'flatNozzle',
        'bentNozzle',
      ] as const) {
        const broken = fixture(0, 0, sign, shape);
        expect(barrelAxis(broken.mesh, broken.candidate, sign)).toBeUndefined();
      }
    },
  );
  it.each([1, -1])(
    'measures a short tube with a damaged rim only along an open, concentric bore facing %s',
    (sign) => {
      const { mesh, candidate, frame } = fixture(0, 0, sign, 'shortTube');
      expect(candidate.reach).toBeLessThan(candidate.width * 3);
      const result = barrelAxis(mesh, candidate, sign)!;
      expect(result).toBeDefined();
      expect(frameErrors(result.frame)).toEqual([]);
      expect(
        vector(result.frame.origin).distanceTo(
          vector(applyFrame(frame, [0, 7.63, 0])),
        ),
      ).toBeLessThan(1e-4);
      expect(result.reach).toBeCloseTo(5.13, 4);
      expect(
        barrelAxis(mesh, { ...candidate, support: undefined }, sign),
      ).toBeUndefined();
      for (const shape of ['closedTube', 'offsetTube'] as const) {
        const broken = fixture(0, 0, sign, shape);
        expect(barrelAxis(broken.mesh, broken.candidate, sign)).toBeUndefined();
      }
    },
  );
  it.each([1, -1])(
    'recovers the center of a faceted bore from concentric rings, facing %s',
    (sign) => {
      const { mesh, candidate, frame } = fixture(0, 0, sign, 'faceted');
      const result = barrelAxis(mesh, candidate, sign)!;
      expect(result).toBeDefined();
      expect(frameErrors(result.frame)).toEqual([]);
      expect(
        vector(result.frame.origin).distanceTo(
          vector(applyFrame(frame, [0, 7.5, 0])),
        ),
      ).toBeLessThan(1e-4);
      expect(
        vector(result.frame.forward).distanceTo(vector(frame.forward)),
      ).toBeLessThan(1e-4);
      expect(result.reach).toBeCloseTo(7.5, 4);
      const flat = fixture(0, 0, sign, 'facetedFlat');
      expect(barrelAxis(flat.mesh, flat.candidate, sign)).toBeUndefined();
    },
  );
  it.each([1, 2, 3])(
    'uses both surviving rings to corroborate a bevel with %i tip vertices',
    (count) => {
      const sign = count === 2 ? -1 : 1;
      const { mesh, candidate } = simplified(count, 0, 0.72, sign);
      expect(candidate).toBeDefined();
      expect(barrelAxis(mesh, candidate, sign)).toBeUndefined();
      const result = barrelSupport(mesh, candidate, sign)!;
      expect(result).toBeDefined();
      expect(frameErrors(result.frame)).toEqual([]);
      expect(result.width).toBeCloseTo(2, 4);
      expect(result.height).toBeCloseTo(2, 4);
      expect(result.reach).toBeCloseTo(7.5, 4);
      expect(
        vector(result.frame.origin).distanceTo(new Vector3(0, sign * 7.5, 0)),
      ).toBeLessThan(1e-5);
      expect(
        barrelSupport(mesh, { ...candidate, support: undefined }, sign),
      ).toBeUndefined();
    },
  );
  it('does not corroborate misaligned rings, a stray spike or a square rotated onto a corner', () => {
    for (const { mesh, candidate } of [
      simplified(1, 0.11),
      simplified(1, 0, 0.15),
      simplified(1, 0, 0.72, 1, 4),
    ]) {
      expect(candidate).toBeDefined();
      expect(barrelSupport(mesh, candidate, 1)).toBeUndefined();
    }
  });
  it.each([
    ['shell', 0, 0, 1],
    ['shell', 0.21, 0.27, 1],
    ['shell', -0.16, -0.2, -1],
    ['trim', -0.18, 0.24, 1],
    ['collar', 0, 0, 1],
    ['vent', 0, 0, 1],
    ['slotted', 0, 0, 1],
    ['lens', 0.08, 0.06, -1],
    ['fin', -0.05, -0.08, 1],
  ] as const)(
    'measures a %s at splay %s, pitch %s and facing %s',
    (kind, splay, pitch, sign) => {
      const { mesh, candidate, frame } = fixture(splay, pitch, sign, kind);
      expect(candidate).toBeDefined();
      const result = barrelAxis(mesh, candidate, sign)!;
      expect(result).toBeDefined();
      expect(frameErrors(result.frame)).toEqual([]);
      expect(result.frame.scale).toBe(1);
      expect(
        vector(result.frame.forward).dot(vector(frame.forward)),
      ).toBeGreaterThan(0.99999);
      expect(vector(result.frame.up).dot(vector(frame.up))).toBeGreaterThan(
        0.99999,
      );
      expect(
        vector(result.frame.origin).distanceTo(
          vector(applyFrame(frame, [0, 7.5, 0])),
        ),
      ).toBeLessThan(0.03);
      expect(result.width).toBeCloseTo(2, 1);
      expect(result.height).toBeCloseTo(1.6, 1);
      expect(result.reach).toBeCloseTo(7.5, 1);
      const root = applyFrame(result.frame, [0, -result.reach, 0]);
      expect(vector(root).distanceTo(vector(frame.origin))).toBeLessThan(0.04);
    },
  );
  it('reads the buried shaft of a shallow beveled plug, measuring only the exposed reach', () => {
    const { mesh, candidate, frame } = fixture(0.01, 0.115, 1, 'buried');
    expect(candidate).toBeDefined();
    const result = barrelAxis(mesh, candidate, 1)!;
    expect(result).toBeDefined();
    expect(
      vector(result.frame.forward).dot(vector(frame.forward)),
    ).toBeGreaterThan(0.99999);
    expect(result.reach).toBeCloseTo(0.45, 2);
    const contact = applyFrame(result.frame, [0, -result.reach, 0]);
    expect(
      vector(contact).distanceTo(vector(applyFrame(frame, [0, 7.05, 0]))),
    ).toBeLessThan(0.03);
  });
  it.each([
    'flat',
    'oblique',
    'box',
    'lopsided',
    'offsetSlots',
    'offsetLens',
    'bent',
    'gap',
    'spike',
    'post',
  ] as const)('withholds an unreliable %s profile', (shape) => {
    const { mesh, candidate } = fixture(0, 0, 1, shape);
    expect(candidate).toBeDefined();
    expect(barrelAxis(mesh, candidate, 1)).toBeUndefined();
  });
  it.each(['flat', 'uneven'] as const)(
    'reports a round %s cap only as independent support, never as an identified bore',
    (shape) => {
      const { mesh, candidate, frame } = fixture(0, 0, 1, shape);
      expect(barrelAxis(mesh, candidate, 1)).toBeUndefined();
      const support = barrelSupport(mesh, candidate, 1)!;
      expect(support).toBeDefined();
      expect(frameErrors(support.frame)).toEqual([]);
      expect(
        vector(support.frame.origin).distanceTo(
          vector(applyFrame(frame, [0, 7.5, 0])),
        ),
      ).toBeLessThan(0.001);
      expect(support.width).toBeCloseTo(2, 2);
      expect(support.height).toBeCloseTo(1.6, 2);
      expect(support.reach).toBeCloseTo(7.5, 2);
      expect(
        barrelSupport(mesh, { ...candidate, support: undefined }, 1),
      ).toBeUndefined();
      expect(
        barrelSupport(mesh, { ...candidate, openings: 6 }, 1),
      ).toBeUndefined();
    },
  );
  it('measures a tapered, tilted shaft behind a broken rim for corroboration only', () => {
    const { mesh, candidate, frame } = fixture(-0.05, -0.08, 1, 'taper');
    expect(barrelAxis(mesh, candidate, 1)).toBeUndefined();
    const support = barrelSupport(mesh, candidate, 1)!;
    expect(support).toBeDefined();
    expect(frameErrors(support.frame)).toEqual([]);
    expect(
      vector(support.frame.forward).dot(vector(frame.forward)),
    ).toBeGreaterThan(0.99999);
    expect(
      vector(support.frame.origin).distanceTo(
        vector(applyFrame(frame, [0, 7.5, 0])),
      ),
    ).toBeLessThan(0.025);
    expect(support.reach).toBeCloseTo(7.5, 1);
    const box = fixture(-0.05, -0.08, 1, 'taperBox');
    expect(barrelSupport(box.mesh, box.candidate, 1)).toBeUndefined();
  });
  it.each([
    'box',
    'oblique',
    'gap',
    'spike',
    'post',
    'bent',
    'lopsided',
    'outlier',
  ] as const)('rejects a %s as separate end support', (shape) => {
    const { mesh, candidate } = fixture(0, 0, 1, shape);
    expect(barrelSupport(mesh, candidate, 1)).toBeUndefined();
  });
  it('excludes launchers, multiple bores, stale contacts and invalid signs', () => {
    const { mesh, candidate } = fixture(0, 0, 1);
    for (const patch of [
      { openings: 6 },
      { twin: true },
      { support: undefined },
      { support: 0 },
      { support: 99 },
      { insert: candidate.support },
      { fittings: [candidate.support!] },
      { shell: 99 },
    ]) {
      expect(barrelAxis(mesh, { ...candidate, ...patch }, 1)).toBeUndefined();
    }
    expect(barrelAxis(mesh, candidate, 0)).toBeUndefined();
    expect(barrelAxis(mesh, candidate, -1)).toBeUndefined();
  });
});
