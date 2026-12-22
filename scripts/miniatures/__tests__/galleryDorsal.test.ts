/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import {
  BoxGeometry,
  LatheGeometry,
  PlaneGeometry,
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

import type { IProtrusion } from '../gallery/stripCandidates';

import { barrelAxis } from '../gallery/barrelAxis';
import { readGalleryJobs } from '../gallery/inputs';
import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { galleryPrints } from '../gallery/selection';
import { barrelShells } from '../gallery/stripCandidates';
import { nestedTubes } from '../gallery/stripComposite';
import { dorsalCannon } from '../gallery/stripDorsal';
import { galleryEyes, stripMesh, StripEdits } from '../gallery/stripMesh';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

function part(geometry: BufferGeometry, material = M.Armor): IMiniatureSurface {
  return {
    group: G.Upper,
    material,
    positions: Float32Array.from(geometry.getAttribute('position').array),
    normals: Float32Array.from(geometry.getAttribute('normal').array),
    indices: Uint32Array.from(geometry.getIndex()!.array),
  };
}

function dorsal(side: number, centered: boolean, change = '') {
  // The vision panel and hull share a vertex. The housing bridges the
  // centerline, but the actual bore can be set to either side.
  const body = part(new BoxGeometry(20, 24, 16, 4, 4, 4).translate(0, 0, 35));
  const eye = part(new BoxGeometry(4.8, 1, 2, 2).translate(0, 12.5, 32), M.Eye);
  const z = 45.8;
  const x = side * (centered ? 3 : 7);
  const roof = part(
    new BoxGeometry(12, 19, 7).translate(
      5 * side,
      -9.5,
      change === 'detached' ? 46.7 : 45.5,
    ),
  );
  const original = [body, eye, roof];
  if (centered)
    original.push(part(new BoxGeometry(4.5, 1.2, 4.5).translate(x, 0, z)));
  const start = centered ? 0.1 : -3;
  const profile = [
    [0, start],
    [1.5, start],
    [1.5, 8],
  ];
  if (change !== 'flat') profile.push([0.8, 8], [0.8, 7.5]);
  profile.push([0, profile.at(-1)![1]]);
  const barrel = part(
    new LatheGeometry(
      profile.map(([r, y]) => new Vector2(r, y)),
      24,
    ).translate(x, 0, z),
    change === 'protected' ? M.Glint : M.Armor,
  );
  if (change === 'second')
    original.push(
      part(
        new LatheGeometry(
          profile.map(([r, y]) => new Vector2(r, y)),
          24,
        ).translate(-x, 0, z),
      ),
    );
  if (change === 'loose')
    original.push(part(new BoxGeometry(0.5, 1, 0.5).translate(x + 1.5, -2, z)));
  if (change === 'screen')
    original.push(part(new BoxGeometry(6, 0.5, 5).translate(x, 10, z)));
  const retained = original.slice();
  original.push(barrel);
  if (change === 'inside' || change === 'outside') {
    const d = change === 'inside' ? 0.35 : 1.25;
    original.push(
      part(
        new PlaneGeometry(0.12, 0.18)
          .rotateX(Math.PI / 2)
          .translate(x + d, 6, z + d),
      ),
    );
  }
  const mesh = stripMesh(original, G.Upper);
  const { eye: glass } = galleryEyes(original, G.Upper);
  const separate = mesh.shells.map(
    ({ lo, hi, id }): IProtrusion => ({ kind: 'shell', shell: id, lo, hi }),
  );
  const barrels = barrelShells(mesh, separate, 1, 49);
  const location = centered
    ? L.CENTER_TORSO
    : side < 0
      ? L.LEFT_TORSO
      : L.RIGHT_TORSO;
  const select = (
    requested: L = location,
    fused: readonly IProtrusion[] = [],
  ) => dorsalCannon(mesh, glass, 49, requested, barrels, fused);
  return { mesh, original, retained, select, location };
}

describe.each([-1, 1])('offset roof cannon on side %i', (side) => {
  it.each([true, false])(
    'takes the whole measured barrel, retaining the collar and roof (central %s)',
    (central) => {
      const { mesh, original, retained, select } = dorsal(
        side,
        central,
        central ? 'inside' : '',
      );
      const gun = select();
      expect(gun).toMatchObject({ kind: 'shell' });
      expect(barrelAxis(mesh, gun!, 1)?.frame.origin[0]).toBeCloseTo(
        side * (central ? 3 : 7),
      );
      const edits = new StripEdits(mesh);
      expect(
        edits.remove([
          ...mesh.shells[gun!.shell].triangles,
          ...nestedTubes(mesh, gun!, 1),
        ]),
      ).toBe(true);
      expect(edits.apply(original)).toEqual(retained);
    },
  );
  it('never reassigns the gun to a different torso or an arm', () => {
    const center = dorsal(side, true);
    const shoulder = dorsal(side, false);
    expect(center.select(shoulder.location)).toBeUndefined();
    expect(shoulder.select(L.CENTER_TORSO)).toBeUndefined();
    expect(
      shoulder.select(side < 0 ? L.RIGHT_TORSO : L.LEFT_TORSO),
    ).toBeUndefined();
    expect(shoulder.select(L.LEFT_ARM)).toBeUndefined();
  });
  it.each(['detached', 'flat', 'protected', 'second', 'screen', 'outside'])(
    'rejects incomplete roof evidence (%s)',
    (change) => {
      expect(dorsal(side, true, change).select()).toBeUndefined();
    },
  );
  it('refuses a rear fitting without its own connection to the retained housing', () => {
    expect(dorsal(side, false, 'loose').select()).toBeUndefined();
  });
  it('refuses a competing fused muzzle high on the hull', () => {
    const { select, location } = dorsal(side, true);
    expect(
      select(location, [
        { kind: 'trim', shell: 0, lo: [-1, 2, 43], hi: [1, 8, 45] },
      ]),
    ).toBeUndefined();
  });
});

itWithModels(
  'pairs the Blitzkrieg roof guns with the stock sections and actual bore directions at both levels',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['blitzkrieg-btz-3f']);
    const rosters = new Map<string, IGalleryRoster>();
    for (const id of job.body.variantIds)
      rosters.set(id, await readGalleryRoster(id, C.BIPED));
    const prints = [...galleryPrints(job, recipes, rosters, directory)];
    for (const [id, location, yaw, reach] of [
      ['blitzkrieg-btz-3f', L.CENTER_TORSO, 5, 7.02],
      ['blitzkrieg-btz-4f', L.LEFT_TORSO, -10, 7.83],
    ] as const) {
      const print = prints.find((p) => p.stockId === id)!;
      expect(print?.score).toMatchObject({
        requested: 1,
        paired: 1,
        issues: 0,
      });
      for (const { original, strip, paired } of [print.studio, print.board]) {
        const [gun] = paired;
        expect(gun).toMatchObject({
          kind: 'shell',
          location,
          rear: false,
          capTriangles: 0,
        });
        const [x, y] = gun.axis!.frame.forward;
        expect((Math.atan2(x, y) * 180) / Math.PI).toBeCloseTo(yaw, 0);
        expect(gun.axis!.reach).toBeCloseTo(reach, 1);
        // Independently select exactly the source shells in the exposed
        // cannon and prove the remaining roof, body and legs are unchanged.
        const mesh = stripMesh(original, G.Upper);
        const weapon = mesh.shells.filter((s) => s.lo[2] > 43 && s.hi[1] > 5);
        const edits = new StripEdits(mesh);
        expect(edits.remove(weapon.flatMap((s) => s.triangles))).toBe(true);
        expect(surfaceDigest(strip.surfaces)).toEqual(
          surfaceDigest(edits.apply(original)),
        );
      }
    }
  },
  30000,
);
