/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { SECTION_TREE } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { IGalleryGeometry } from '../gallery/types';

import { stripGalleryWeapons } from '../gallery/strip';

const geometry: IGalleryGeometry = {
  configuration: MechConfiguration.BIPED,
  sections: SECTION_TREE.map((n) => n.id),
  rigid: false,
  waist: 50,
  cockpit: [0, 7, 92, 6, 3],
};

function surface(mesh: BoxGeometry, group = G.Upper): IMiniatureSurface {
  mesh.computeVertexNormals();
  return {
    group,
    material: M.Armor,
    indices: Uint32Array.from(mesh.getIndex()!.array),
    positions: Float32Array.from(mesh.getAttribute('position').array),
    normals: Float32Array.from(mesh.getAttribute('normal').array),
  };
}

/** A long barrel with a broad rear shoulder, a lower rail tapering to
 * a blunt point and short paired braces. Only one brace is inside the
 * initial center-torso search window. */
function beam(rail = false, taper = true, barrelWidth = 3.3) {
  const mesh = new BoxGeometry(2, 2, 2, 1, 2, 1);
  const vertices = mesh.getAttribute('position');
  for (let i = 0; i < vertices.count; i++) {
    const y = vertices.getY(i);
    const narrow = rail ? y > 0 && taper : y >= 0;
    const width = rail ? (narrow ? 1.3 : 3.4) : narrow ? barrelWidth : 5.2;
    const height = rail ? (narrow ? 0.9 : 2.3) : 3.8;
    vertices.setXYZ(
      i,
      5.8 + (width * vertices.getX(i)) / 2,
      rail
        ? y === -1
          ? 2
          : y === 0
            ? 12
            : 19
        : y === -1
          ? 1
          : y === 0
            ? 2.5
            : 23,
      (rail ? 36.7 : 38) + (height * vertices.getZ(i)) / 2,
    );
  }
  return surface(mesh);
}
const brace = (x: number) =>
  surface(new BoxGeometry(1.9, 3.9, 2).translate(x, 4.7, 38.6));
const left = brace(3.8),
  right = brace(7.8),
  barrel = beam(),
  rail = beam(true);
const hull = [
  surface(new BoxGeometry(9, 5, 25).translate(0, 0, 12.5), G.Lower),
  surface(new BoxGeometry(20, 6, 25).translate(0, 0, 37.5)),
  ...[-1, 1].map((d) =>
    surface(new BoxGeometry(5, 6, 8).translate(16 * d, 0, 33)),
  ),
];
const loadout = [
  {
    instanceId: 'gauss',
    name: 'Improved Heavy Gauss Rifle',
    equipmentId: 'improved-heavy-gauss-rifle',
    location: L.CENTER_TORSO,
    isRearMounted: false,
  },
];
const pieces = [barrel, rail, left, right];

/** A fused, narrow shroud, and a second shell running from behind its
 * shoulder to a tapered tip beyond the end of the shroud. */
function shroudPart(
  inner: boolean,
  offset = 0,
  sign = 1,
  root: [number, number] = [0, 1.55],
) {
  const mesh = new BoxGeometry(2, 2, 2, 1, 5, 1);
  const v = mesh.getAttribute('position');
  const rings = inner
    ? [
        [...root, 0],
        [4, 1.55, 0],
        [5, 0.95, 0],
        [7, 0.95, 1],
        [13, 0.95, 1],
        [14.5, 0.55, 1],
      ]
    : [
        [-4, 4, 0],
        [3, 4, 0],
        [3, 1.4, 0],
        [5, 1.4, 0],
        [7, 1.4, 1],
        [13, 1.4, 1],
      ];
  for (let i = 0; i < v.count; i++) {
    const [y, radius, rise] = rings[Math.round((v.getY(i) + 1) * 2.5)];
    v.setXYZ(
      i,
      -16 + offset + sign * radius * v.getX(i),
      sign * y,
      33 + rise + radius * v.getZ(i),
    );
  }
  return surface(mesh);
}

describe('barrel inside a fused shroud', () => {
  const base = hull.slice(0, 2);
  const gun = { ...loadout[0], location: L.LEFT_ARM };
  it.each([1, -1])(
    'removes both parts atomically and keeps the original shoulder cap, facing %s',
    (sign) => {
      const arm = shroudPart(false, 0, sign),
        core = shroudPart(true, 0, sign);
      const mounts = [{ ...gun, isRearMounted: sign < 0 }];
      const bare = stripGalleryWeapons([...base, arm], geometry, mounts);
      expect(bare.removals).toHaveLength(1);
      for (const order of [
        [arm, core],
        [core, arm],
      ]) {
        const source = [...base, ...order];
        const before = surfaceDigest(source);
        const fit = stripGalleryWeapons(source, geometry, mounts);
        expect(fit.warnings).toEqual([]);
        expect(fit.removals).toHaveLength(1);
        const [root] = fit.removals;
        expect(root.kind).toBe('trim');
        expect(root.removedTriangles).toBe(
          bare.removals[0].removedTriangles + core.indices.length / 3,
        );
        expect(root.capTriangles).toBe(bare.removals[0].capTriangles);
        expect(root.reach! + sign * root.center[1]).toBeCloseTo(14.5);
        expect(root.axis).toBeUndefined();
        expect(root.supportAxis).toBeUndefined();
        expect(surfaceDigest(fit.surfaces)).toBe(surfaceDigest(bare.surfaces));
        expect(surfaceDigest(source)).toBe(before);
      }
    },
  );
  const insert = shroudPart(true);
  const bracket = surface(
    new BoxGeometry(0.5, 0.4, 0.5).translate(-15.2, 13.75, 34),
  );
  it.each([
    ['protected', [{ ...insert, material: M.Helmet }]],
    ['competing', [insert, shroudPart(true, 0.05)]],
    ['offset', [shroudPart(true, 0.6)]],
    ['separately attached', [insert, bracket]],
    ['unsupported behind the cut', [shroudPart(true, 0, 1, [0, 0.55])]],
    [
      'projecting through the back of the arm',
      [shroudPart(true, 0, 1, [-5, 1.55])],
    ],
  ] as const)('leaves a core that is %s intact with its shroud', (_, extra) => {
    const source = [...base, shroudPart(false), ...extra];
    const fit = stripGalleryWeapons(source, geometry, [gun]);
    expect(fit.removals).toEqual([]);
    expect(fit.warnings.join(' ')).toMatch(/Left Arm/);
    expect(fit.surfaces).toBe(source);
  });
});

describe('braced heavy cannon', () => {
  it('identifies the barrel socket rather than one small brace and removes the entire assembly in either shell order', () => {
    for (const group of [pieces, pieces.slice().reverse()]) {
      const source = [...hull, ...group];
      const before = surfaceDigest(source);
      const result = stripGalleryWeapons(source, geometry, loadout);
      expect(result.warnings).toEqual([]);
      expect(result.removals).toHaveLength(1);
      expect(result.removals[0].center[0]).toBeCloseTo(5.8);
      expect(result.removals[0].center[1]).toBeCloseTo(3);
      expect(result.removals[0].width).toBeCloseTo(5.2);
      expect(result.surfaces).toEqual(hull);
      expect(surfaceDigest(source)).toBe(before);
    }
  });
  it('leaves an uncertain brace and nearby long barrel for review', () => {
    for (const group of [
      [barrel, left],
      [barrel, rail, left],
      [barrel, beam(true, false), left, right],
      [beam(false, true, 1.9), rail, left, right],
      [barrel, rail, left, brace(8.8)],
      [barrel, rail, left, { ...right, material: M.Helmet }],
      [{ ...barrel, material: M.Glint }, rail, left, right],
      [barrel, { ...rail, material: M.Eye }, left, right],
    ]) {
      const source = [...hull, ...group];
      const result = stripGalleryWeapons(source, geometry, loadout);
      expect(result.removals).toEqual([]);
      expect(result.surfaces).toBe(source);
      expect(result.warnings.join(' ')).toMatch(/Center Torso/);
    }
  });
  it('does not combine distinct same-side weapons or use a single laser as evidence for a heavy cannon', () => {
    const laser = {
      instanceId: 'laser',
      name: 'Medium Laser',
      equipmentId: 'medium-laser',
      location: L.CENTER_TORSO,
      isRearMounted: false,
    };
    for (const roster of [
      [laser],
      [...loadout, { ...laser, location: L.RIGHT_TORSO }],
    ]) {
      const result = stripGalleryWeapons(
        [...hull, ...pieces],
        geometry,
        roster,
      );
      expect(result.removals.some((r) => r.location === L.CENTER_TORSO)).toBe(
        false,
      );
      expect(result.warnings.join(' ')).toMatch(/Center Torso/);
    }
  });
});
