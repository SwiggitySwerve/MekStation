/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import {
  BoxGeometry,
  LatheGeometry,
  Vector2,
  type BufferGeometry,
} from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { ICandidate, IProtrusion } from '../gallery/stripCandidates';

import { barrelAxis } from '../gallery/barrelAxis';
import { pairedBarrel } from '../gallery/barrels';
import { readGalleryJobs, readGalleryLevel } from '../gallery/inputs';
import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontArmBore } from '../gallery/stripArmBore';
import { barrelShape, supported } from '../gallery/stripCandidates';
import { stripMesh, StripEdits } from '../gallery/stripMesh';
import { physicalSectionsForBody } from '../mounts/hardpoints';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

function pitched(change = '') {
  const surface = (
    geometry: BufferGeometry,
    material = M.Armor,
  ): IMiniatureSurface => ({
    material,
    group: G.Upper,
    positions: Float32Array.from(geometry.getAttribute('position').array),
    normals: Float32Array.from(geometry.getAttribute('normal').array),
    indices: Uint32Array.from(geometry.getIndex()!.array),
  });
  const box = (
    x: number,
    y: number,
    z: number,
    w: number,
    d: number,
    h: number,
  ) => surface(new BoxGeometry(w, d, h).translate(x, y, z));
  const x = 16,
    z = 30;
  const body = box(x, 6, z, 7, 8, 10);
  const tube = (x: number, tilt: number, material = M.Weapon) => {
    const profile = [
      [0, -5],
      [1, -5],
      [1, 10],
    ];
    if (change !== 'flat')
      profile.push([0.53, 10], [0.53, change === 'shallow' ? 9.96 : 9.65]);
    profile.push([0, profile.at(-1)![1]]);
    return surface(
      new LatheGeometry(
        profile.map(([r, y]) => new Vector2(r, y)),
        32,
      )
        .rotateX(tilt)
        .translate(x, 10, z),
      material,
    );
  };
  const ram = change.endsWith('ram');
  const angle = change === 'level' || ram ? 0 : -0.36;
  const original = [
    body,
    tube(x, angle, change === 'protected' ? M.Glint : M.Weapon),
  ];
  if (change === 'second') original.push(tube(18.4, angle));
  if (change === 'obstructed') original.push(box(x, 23, 26.5, 1, 1, 1));
  if (ram) {
    const end = change === 'shallow-ram' ? 14.25 : 13.9;
    const profile = [
      [0, 5],
      [0.8, 5],
      [0.8, end],
      [0.37, 14.4],
      [0, 14.4],
    ];
    original.push(
      surface(
        new LatheGeometry(
          profile.map(([r, y]) => new Vector2(r, y)),
          32,
        ).translate(x + (change === 'separate-ram' ? 2.3 : 1.7), 0, z),
      ),
    );
  }
  const mesh = stripMesh(original, G.Upper);
  const pieces = mesh.shells.map(
    ({ id, lo, hi }): IProtrusion => ({ shell: id, kind: 'shell', lo, hi }),
  );
  const name = change === 'loadout' ? 'Medium Laser' : 'AC/10';
  const loadout = [
    { name, equipmentId: name, location: L.RIGHT_ARM, instanceId: 'arm' },
  ];
  const select = (rivals: ICandidate[] = []) =>
    frontArmBore(mesh, rivals, pieces, 50, loadout, L.RIGHT_ARM);
  return { mesh, original, pieces, select };
}

it('measures a tilted barrel by the physical cross section and keeps its backing', () => {
  const { mesh, original, pieces, select } = pitched();
  expect(barrelShape(pieces[1], 50)).toBe(false);
  const gun = select();
  expect(gun?.shell).toBe(1);
  expect(barrelAxis(mesh, gun!, 1)?.frame.forward[2]).toBeCloseTo(
    Math.sin(-0.36),
    3,
  );
  const edits = new StripEdits(mesh);
  expect(edits.remove(mesh.shells[gun!.shell].triangles)).toBe(true);
  expect(edits.apply(original)).toEqual([original[0]]);
});

it.each([
  'flat',
  'shallow',
  'obstructed',
  'second',
  'protected',
  'level',
  'loadout',
])('leaves uncertain arm geometry intact (%s)', (change) => {
  expect(pitched(change).select()).toBeUndefined();
});

it('keeps a competing unresolved trim in the decision', () => {
  const { mesh, pieces, select } = pitched();
  const shell = supported(mesh, pieces[1], 1, 50)!;
  const trim = { ...shell, kind: 'trim' as const, shell: 0 };
  expect(select([trim, { ...trim }])).toBeUndefined();
});

it.each(['ram', 'shallow-ram', 'separate-ram'])(
  'disambiguates only a physically connected, convex secondary shaft (%s)',
  (change) => {
    const { mesh, pieces, select } = pitched(change);
    const both = pieces.slice(1).map((p) => supported(mesh, p, 1, 50)!);
    expect(both.every((c) => c && barrelAxis(mesh, c, 1))).toBe(true);
    expect(select(both.reverse())?.shell).toBe(
      change === 'ram' ? 1 : undefined,
    );
  },
);

for (const [ref, id, tip, reach] of [
  ['urbanmech-um-r60', 'urbanmech-metro-1', 20.3, 15.8],
  ['reconquista-unknown', 'reconquista-standard', 29, 3.44],
  ['hatamoto-kaze-htm-27v', 'hatamoto-kaze-htm-27v', 16.8, 5.47],
] as const) {
  itWithModels(
    'removes only the right-arm cannon on ' + id + ' at both levels',
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs([ref]);
      const rosters = new Map<string, IGalleryRoster>();
      for (const variant of job.body.variantIds)
        rosters.set(variant, await readGalleryRoster(variant, C.BIPED));
      const print = selectGalleryPrint(job, recipes, rosters, directory);
      expect(print.asset.id).toBe(id);
      const { loadout } = rosters.get(print.stockId)!;
      const arm = loadout.filter((m) => m.location === L.RIGHT_ARM);
      for (const { original, paired } of [print.studio, print.board]) {
        // Pair with the complete roster. The opposite PPC corroborates
        // the small shift of the simplified Hatamoto-Kaze collar.
        const active = paired.filter((m) => m.location === L.RIGHT_ARM);
        expect(active).toHaveLength(1);
        expect(active[0].axis?.reach).toBeCloseTo(reach, 1);
        const result = stripGalleryWeapons(original, print.geometry, arm);
        expect(result.warnings).toEqual([]);
        expect(result.removals).toHaveLength(1);
        const [gun] = result.removals;
        expect(gun).toMatchObject({
          kind: 'shell',
          location: L.RIGHT_ARM,
          rear: false,
          capTriangles: 0,
        });
        expect(gun.axis).toBeDefined();
        const mesh = stripMesh(original, G.Upper);
        const desired = mesh.shells.filter(
          (s) => s.lo[0] > 8 && Math.abs(s.hi[1] - tip) < 0.1,
        );
        expect(desired).toHaveLength(1);
        const expected = new StripEdits(mesh);
        expect(expected.remove(desired[0].triangles)).toBe(true);
        expect(surfaceDigest(result.surfaces)).toEqual(
          surfaceDigest(expected.apply(original)),
        );
      }
    },
    30000,
  );
}

function reaching(change = '') {
  const { original } = pitched('level');
  const moved = (s: IMiniatureSurface, x: number): IMiniatureSurface => ({
    ...s,
    positions: s.positions.map((v, i) => (i % 3 === 0 ? v + x : v)),
  });
  const farArm = pitched(
    change === 'capped'
      ? 'flat'
      : change === 'shielded'
        ? 'protected'
        : 'level',
  ).original;
  const fixture = [...original, ...farArm.map((s) => moved(s, -32))];
  if (change === 'extra') fixture.push(moved(farArm[1], -29.5));
  if (change === 'extra-closed')
    fixture.push(moved(pitched('flat').original[1], -29.5));
  const mesh = stripMesh(fixture, G.Upper);
  const front = [L.LEFT_ARM, L.RIGHT_ARM].map((location) => ({
    location,
    name: 'AC/10',
    equipmentId: 'AC/10',
    instanceId: location,
    isRearMounted: change === 'rear' && location === L.LEFT_ARM,
  }));
  const eye = {
    has: true,
    lo: [-2, 0, change === 'high' ? 33 : 39],
    hi: [2, 5, 40],
  } as const;
  return frontArmBore(mesh, [], [], 50, front, L.RIGHT_ARM, eye);
}

it('corroborates both forward guns below a low cockpit', () => {
  expect(reaching()?.shell).toBe(1);
});
it.each(['capped', 'shielded', 'extra', 'extra-closed', 'rear', 'high'])(
  'does not infer low arm ownership with a competing or missing peer (%s)',
  (change) => {
    expect(reaching(change)).toBeUndefined();
  },
);

for (const [id, want] of [
  ['falconer-flc-8r', [18, 19, 22]],
  ['falconer-flc-9r', [19, 20]],
] as const) {
  itWithModels(
    'keeps housings and buried collars when recovering the low arms of ' + id,
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs(['falconer-flc-8r']);
      const asset = job.body.models.find((m) => m.id === id)!;
      const recipe = recipes.find((r) => r.models.some((m) => m.id === id))!;
      const { waist, cockpit } = recipe.treatment;
      const geometry = {
        waist,
        cockpit,
        rigid: false,
        configuration: C.BIPED,
        sections: physicalSectionsForBody(id, C.BIPED),
        rearLocations: [],
      };
      const { loadout } = await readGalleryRoster(id, C.BIPED);
      const arms = loadout.filter(
        (m) => m.location === L.LEFT_ARM || m.location === L.RIGHT_ARM,
      );
      const removed = (['studio', 'board'] as const).map((level) => {
        const original = readGalleryLevel(asset, level, directory);
        const result = stripGalleryWeapons(original, geometry, arms);
        expect(result.warnings).toEqual([]);
        expect(result.removals).toHaveLength(2);
        const mesh = stripMesh(original, G.Upper);
        const expected = new StripEdits(mesh);
        expect(
          expected.remove(want.flatMap((id) => mesh.shells[id].triangles)),
        ).toBe(true);
        expect(surfaceDigest(result.surfaces)).toEqual(
          surfaceDigest(expected.apply(original)),
        );
        if (level === 'board') {
          const unpaired = stripGalleryWeapons(
            original,
            geometry,
            arms.slice(0, 1),
          );
          expect(unpaired.removals).toHaveLength(0);
          const noEye = original.map((s) =>
            s.material === M.Eye ? { ...s, material: M.Armor } : s,
          );
          expect(
            stripGalleryWeapons(noEye, geometry, arms).removals,
          ).toHaveLength(0);
        }
        return result.removals;
      });
      for (const side of [L.LEFT_ARM, L.RIGHT_ARM]) {
        const [studio, board] = removed.map(
          (roots) => roots.find((r) => r.location === side)!,
        );
        expect(pairedBarrel(board, studio)).toBeDefined();
      }
    },
    30000,
  );
}
