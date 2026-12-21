/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry, ExtrudeGeometry, Shape, Vector2 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IRemoval } from '../gallery/types';

import { registerRaisedRacks } from '../gallery/raisedRacks';
import { countOpenSeams } from '../gallery/verifySeams';

// A fused hull with two side towers and a separate spine between them.
// The old torso wall runs through each tower. Each arm nicks its far edge.
function hull(right = 10, material = M.Armor, offset = 0): IMiniatureSurface {
  const shape = new Shape(
    [
      [-14, 20],
      [14, 20],
      [14, 39],
      [right, 39],
      [right, 50],
      [4 + offset, 50],
      ...(offset
        ? [
            [4 + offset, 42],
            [4, 41],
          ]
        : []),
      [4, 39],
      [1, 39],
      [1, 46],
      [-1, 46],
      [-1, 39],
      [-4, 39],
      [-4, 50],
      [-10, 50],
      [-10, 39],
      [-14, 39],
    ].map(([x, z]) => new Vector2(x, z)),
  );
  const geometry = new ExtrudeGeometry(shape, { depth: 8, bevelEnabled: false })
    .rotateX(Math.PI / 2)
    .translate(0, 4, 0);
  const p = geometry.getAttribute('position');
  return {
    group: G.Upper,
    material,
    positions: Float32Array.from(p.array),
    normals: Float32Array.from(geometry.getAttribute('normal').array),
    indices: Uint32Array.from({ length: p.count }, (_, i) => i),
  };
}

function box(x: number, y: number, z: number, material: M): IMiniatureSurface {
  const geo = new BoxGeometry(4, 2, 2).translate(x, y, z);
  return {
    group: G.Upper,
    material,
    positions: Float32Array.from(geo.getAttribute('position').array),
    normals: Float32Array.from(geo.getAttribute('normal').array),
    indices: Uint32Array.from(geo.getIndex()!.array),
  };
}
const glass = box(0, 6, 36, M.Eye);
const body = [hull(), glass];
const head: ISectionCut = {
  group: G.Upper,
  section: S.HEAD,
  mode: Mode.CLIP_AND_CAP,
  plane: { point: [0, 4.8, 0], normal: [0, 1, 0] },
  clipBounds: true,
  bounds: { lo: [-3, -8, 33], hi: [3, 8, 40] },
};
const wall = (section: S, x: number): ISectionCut => ({
  group: G.Upper,
  section,
  mode: Mode.CLIP_AND_CAP,
  plane: { point: [x, 0, 0], normal: [Math.sign(x), 0, 0] },
});
const cuts = [
  head,
  wall(S.LEFT_TORSO, -6.5),
  wall(S.RIGHT_TORSO, 6.5),
  wall(S.LEFT_UPPER_ARM, -9.6),
  wall(S.RIGHT_UPPER_ARM, 9.6),
];
const stock: IMiniatureMount[] = [L.LEFT_TORSO, L.RIGHT_TORSO].map(
  (location) => ({
    instanceId: location,
    location,
    equipmentId: 'lrm-20',
    name: 'LRM 20',
    isRearMounted: false,
  }),
);
const register = (surfaces = body, mounts = stock, paired: IRemoval[] = []) =>
  registerRaisedRacks(surfaces, cuts, paired, C.BIPED, mounts);
function corners(surfaces: readonly IMiniatureSurface[]) {
  return new Set(
    surfaces.flatMap((s) =>
      Array.from(s.indices, (i) => s.positions.slice(i * 3, i * 3 + 3).join()),
    ),
  );
}

describe('paired launchers welded to the upper hull', () => {
  it.each([
    [S.LEFT_TORSO, S.LEFT_UPPER_ARM, -1],
    [S.RIGHT_TORSO, S.RIGHT_UPPER_ARM, 1],
  ] as const)(
    'removes the whole %s tower while preserving it for arm and head loss',
    (side, arm, sign) => {
      const fitted = register();
      const after = (section: S) => {
        const omitted = sectionSubtree(section, C.BIPED);
        const loss = segmentBodySurfaces(body, omitted, fitted).surfaces;
        expect(
          countOpenSeams(
            body,
            loss,
            fitted.filter((c) => omitted.includes(c.section)),
          ),
        ).toBe(0);
        return corners(loss);
      };
      const torso = after(side),
        limb = after(arm),
        nose = after(S.HEAD);
      for (const x of [4, 10])
        for (const y of [-4, 4]) {
          const near = [sign * x, y, 50].join(),
            far = [-sign * x, y, 50].join();
          expect(torso.has(near)).toBe(false);
          expect(torso.has(far)).toBe(true);
          expect(limb.has(near)).toBe(true);
          expect(nose.has(near)).toBe(true);
        }
      expect(torso.has([sign, 4, 46].join())).toBe(true);
      expect(torso.has([sign * 4, 4, 39].join())).toBe(true);
      expect(limb.has([sign * 14, 4, 39].join())).toBe(false);
      for (const pt of corners([glass])) expect(torso.has(pt)).toBe(true);
      expect(fitted.slice(0, 3)).toEqual(cuts.slice(0, 3));
    },
  );
  it('takes a slightly offset tower’s inboard foot without changing its lower wall', () => {
    const parts = [hull(10.15, M.Armor, 0.15), glass];
    const after = segmentBodySurfaces(
      parts,
      [S.RIGHT_TORSO],
      register(parts),
    ).surfaces;
    expect(corners(parts).has('4,4,41')).toBe(true);
    expect(corners(after).has('4,4,41')).toBe(false);
    expect(corners(after).has('4,4,39')).toBe(true);
  });
  it('leaves unmatched rosters, ambiguous shells and protected paint alone', () => {
    expect(register(body, stock.slice(0, 1))).toBe(cuts);
    expect(
      register(body, [stock[0], { ...stock[1], isRearMounted: true }]),
    ).toBe(cuts);
    expect(
      register(body, [
        stock[0],
        { ...stock[1], name: 'LRM 10', equipmentId: 'lrm-10' },
      ]),
    ).toBe(cuts);
    expect(register(body, [...stock, stock[1]])).toBe(cuts);
    expect(register([hull(8), glass])).toBe(cuts);
    expect(register([hull(10, M.Helmet), glass])).toBe(cuts);
    expect(register([hull(), glass, box(6, 0, 48, M.Armor)])).toBe(cuts);
    const wrong: IRemoval = {
      kind: 'wells',
      location: L.LEFT_TORSO,
      center: [-7, 4, 47],
      width: 4,
      height: 4,
      openings: 20,
      rear: false,
      removedTriangles: 80,
      capTriangles: 10,
    };
    expect(register(body, stock, [wrong])).toBe(cuts);
    expect(
      register(body, stock, [wrong, { ...wrong, location: L.RIGHT_TORSO }]),
    ).toBe(cuts);
  });
});
