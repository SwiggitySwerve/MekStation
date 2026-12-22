/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import {
  BoxGeometry,
  LatheGeometry,
  Vector2,
  type BufferGeometry,
} from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import type { ICandidate, IProtrusion } from '../gallery/stripCandidates';

import { supported } from '../gallery/stripCandidates';
import { nestedTubes } from '../gallery/stripComposite';
import { mirroredLiner, tripleLiner } from '../gallery/stripJacket';
import { stripMesh, StripEdits } from '../gallery/stripMesh';

function fixtures(sign: number) {
  const surface = (
    g: BufferGeometry,
    material = M.Armor,
  ): IMiniatureSurface => {
    if (sign < 0) g.scale(1, -1, 1);
    return {
      material,
      group: G.Upper,
      positions: Float32Array.from(g.getAttribute('position').array),
      normals: Float32Array.from(g.getAttribute('normal').array),
      indices: Uint32Array.from(g.getIndex()!.array),
    };
  };
  const box = (
    x: number,
    y: number,
    z: number,
    w: number,
    d: number,
    h: number,
  ) => surface(new BoxGeometry(w, d, h).translate(x, y, z), M.Weapon);
  return { surface, box };
}

function jacket(sign: number, change = '') {
  const { surface, box } = fixtures(sign);
  const hull = box(0.8, 0, 36, 9, 10, 9);
  const rib = box(4.1, 4, 35.5, 2.2, 3.3, 1.6);
  const jacket = box(6.8, 2.1, 39.7, 3.6, 15, 3.4);
  const rear = box(6.8, change === 'gap' ? -3.2 : -2, 39.7, 4.4, 6, 4.2);
  const original = [hull, rib, jacket, rear];
  const count = change === 'two' ? 2 : 3;
  for (let i = 0; i < count; i++) {
    const angle = Math.PI * (1 / 6 + (i * 2) / 3);
    const x = 6.8 + 0.75 * Math.cos(angle);
    const z =
      39.7 +
      0.75 * Math.sin(angle) +
      (change === 'offset' && i === 0 ? 0.45 : 0);
    const points = [
      [0, 0.1],
      [0.5, 0.25],
      [0.5, 10],
    ];
    if (change !== 'flat' || i !== 0) points.push([0.12, 10], [0.12, 9.85]);
    points.push([0, points.at(-1)![1]]);
    const tube = new LatheGeometry(
      points.map(([r, y]) => new Vector2(r, y)),
      24,
    ).translate(x, 0, z);
    // Three separate noses welded only at a shared point behind the collar.
    const p = tube.getAttribute('position');
    for (let j = 0; j < p.count; j++)
      if (p.getY(j) < 0.2) p.setXYZ(j, 6.8, 0.1, 39.7);
    original.push(
      surface(tube, change === 'protected' && i === 0 ? M.Eye : M.Armor),
    );
  }
  if (change === 'stray') original.push(box(6.8, 7, 38.45, 0.2, 0.6, 0.3));
  if (change === 'stud') original.push(box(7.7, 9.8, 38.53, 0.52, 0.1, 0.03));
  if (change === 'rods' || change === 'partial') {
    for (let i = 0; i < (change === 'partial' ? 2 : 3); i++) {
      const angle = Math.PI * (1 / 6 + (i * 2) / 3);
      original.push(
        box(
          6.8 + 0.38 * Math.cos(angle),
          5.5,
          39.7 + 0.38 * Math.sin(angle),
          0.32,
          4,
          0.32,
        ),
      );
    }
  }
  const mesh = stripMesh(original, G.Upper);
  const part = (id: number): IProtrusion => ({
    kind: 'shell',
    shell: id,
    lo: mesh.shells[id].lo,
    hi: mesh.shells[id].hi,
  });
  const insert = part(4);
  const ledge = supported(mesh, part(1), sign, 44)!;
  const shroud: ICandidate = {
    kind: 'trim',
    shell: 2,
    lo: [5, sign > 0 ? 1.6 : -9.6, 38],
    hi: [8.6, sign > 0 ? 9.6 : -1.6, 41.4],
    center: [6.8, sign * 1.6, 39.7],
    width: 3.6,
    height: 3.4,
    reach: 8,
  };
  const matched = supported(mesh, insert, sign, 44);
  const observed = [ledge, shroud, ...(matched ? [matched] : [])];
  expect(ledge).toBeDefined();
  const resolve = (candidates = observed) =>
    tripleLiner(mesh, candidates, [part(1), insert], sign, 44);
  return { original, mesh, observed, resolve };
}

describe.each([1, -1])('three bores in one jacket facing %i', (sign) => {
  it.each(['', 'rods'])(
    'retains the housing and rib, removing exactly the liner and its internal parts (%s)',
    (change) => {
      const { original, mesh, resolve, observed } = jacket(sign, change);
      const found = resolve();
      expect(found).toMatchObject({ kind: 'shell', shell: 4, support: 2 });
      expect(found!.center[1]).toBeCloseTo(9.6 * sign);
      expect(found!.reach).toBeCloseTo(0.4);
      expect(found!.width).toBeGreaterThan(2);
      expect(resolve(observed.slice(0, 2))).toEqual(found);
      expect(resolve(observed.slice().reverse())).toEqual(found);
      const edits = new StripEdits(mesh);
      expect(
        edits.remove([
          ...mesh.shells[4].triangles,
          ...nestedTubes(mesh, found!, sign),
        ]),
      ).toBe(true);
      expect(edits.apply(original)).toEqual(original.slice(0, 4));
    },
  );

  it.each([
    'two',
    'offset',
    'gap',
    'flat',
    'protected',
    'stray',
    'partial',
    'stud',
  ])('abstains when the evidence is %s', (change) => {
    expect(jacket(sign, change).resolve()).toBeUndefined();
  });

  it('keeps a competing trim or other supported barrel ambiguous', () => {
    const { resolve, observed } = jacket(sign);
    expect(
      resolve([...observed, { ...observed[1], shell: 3 }]),
    ).toBeUndefined();
    expect(
      resolve([...observed, { ...observed[0], shell: 3 }]),
    ).toBeUndefined();
  });
});

function twins(sign: number, change = '') {
  const { surface, box } = fixtures(sign);
  const original: IMiniatureSurface[] = [];
  for (const side of [1, -1]) {
    const x = side * 8 + (change === 'shifted' && side === -1 ? 0.5 : 0);
    const lathe = (profile: number[][], material = M.Weapon) =>
      surface(
        new LatheGeometry(
          profile.map(([r, y]) => new Vector2(r, y)),
          24,
        ).translate(x, 0, 35),
        material,
      );
    const liner = lathe(
      [
        [0, 0.5],
        [1, 0.5],
        [1, 20.15],
        [0, 20.15],
      ],
      change === 'protected' && side === 1 ? M.Glint : M.Armor,
    );
    // Both ends and the overall bounds still match when the middle flares.
    const flare =
      change === 'flared' && side === -1
        ? [
            [2, 12],
            [2.4, 13],
            [2, 14],
          ]
        : [];
    const rim =
      change === 'flat'
        ? [[0, 20]]
        : [
            [1.5, 20],
            [1.5, 19.65],
            [0, 19.65],
          ];
    const jacket = lathe([
      [0, 1],
      [3.5, 1],
      [3.5, 5],
      [2, 5.1],
      ...flare,
      [2, 20],
      ...rim,
    ]);
    const collar = box(x, 0.5, 35, 5, 5, 5);
    const loose =
      (change === 'floating' && side === 1) ||
      (change === 'opposite' && side === -1);
    const rail = box(x + side, loose ? 7 : 5.5, 35, 0.25, 7, 0.3);
    original.push(liner, jacket, collar, rail);
  }
  const mesh = stripMesh(original, G.Upper);
  const barrels = [0, 4].map(
    (shell): IProtrusion => ({
      kind: 'shell',
      shell,
      lo: mesh.shells[shell].lo,
      hi: mesh.shells[shell].hi,
    }),
  );
  const own = supported(mesh, barrels[0], sign, 42)!;
  const ring = { lo: [6, sign * 6, 33], hi: [10, sign * 6, 37] } as const;
  const trim: ICandidate = {
    kind: 'trim',
    shell: 1,
    lo: [6, sign > 0 ? 6 : -20, 33],
    hi: [10, sign > 0 ? 20 : -6, 37],
    ring,
    center: [8, sign * 6, 35],
    width: 4,
    height: 4,
    reach: 14,
  };
  expect(own).toBeDefined();
  const resolve = (list = [own, trim]) =>
    mirroredLiner(
      mesh,
      list,
      change === 'missing' ? barrels.slice(0, 1) : barrels,
      sign,
      42,
    );
  return { resolve, mesh, own, trim, original };
}

describe.each([1, -1])('matching long gun jackets facing %i', (sign) => {
  it('keeps the fused jacket, rear collar and supported rail when only the liner is replaceable', () => {
    const { resolve, mesh, own, trim, original } = twins(sign);
    expect(resolve()).toBe(own);
    expect(resolve([trim, own])).toBe(own);
    const edits = new StripEdits(mesh);
    expect(edits.remove(mesh.shells[own.shell].triangles)).toBe(true);
    expect(edits.apply(original)).toEqual(original.slice(1));
  });
  it.each([
    'floating',
    'opposite',
    'protected',
    'missing',
    'flared',
    'shifted',
    'flat',
  ])('abstains on inconsistent evidence (%s)', (change) => {
    expect(twins(sign, change).resolve()).toBeUndefined();
  });
  it('requires one shell and the actual jacket that supports it', () => {
    const { resolve, own, trim } = twins(sign);
    expect(resolve([own, trim, own])).toBeUndefined();
    expect(resolve([own, { ...trim, shell: 5 }])).toBeUndefined();
  });
});
