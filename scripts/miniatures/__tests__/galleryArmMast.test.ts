/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  SectionCutMode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { keepMastOnTorso } from '../gallery/cutsArmMast';
import { stripMesh } from '../gallery/stripMesh';

const arm: ISectionCut = {
  section: SectionId.RIGHT_UPPER_ARM,
  group: G.Lower,
  mode: SectionCutMode.CLIP_AND_CAP,
  bounds: { lo: [0, 0, 60], hi: [16, 26, 100] },
  plane: { point: [10, 0, 0], normal: [1, 0, 0] },
};

function sample({
  edge = 10.4,
  start = 83,
  reach = 26,
  material = M.Armor,
  closed = false,
} = {}) {
  const part = (
    material: M,
    points: number[],
    faces: number[],
  ): IMiniatureSurface => ({
    group: G.Lower,
    material,
    positions: new Float32Array(points),
    normals: new Float32Array(points.length),
    indices: new Uint32Array(faces),
  });
  // A single welded stand with a reaching sleeve and a roof detail.
  const stand = part(
    M.Frame,
    [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 60],
    [0, 1, 4, 1, 2, 4, 2, 3, 4, 3, 0, 4, ...(closed ? [2, 1, 0, 0, 3, 2] : [])],
  );
  const sleeve = part(
    M.Weapon,
    [0, 0, 60, 12, 1, 61, 16, reach, 74],
    [0, 1, 2],
  );
  const roof = part(
    material,
    [0, 0, 60, 0, 1, start, 8, 1, 86, edge, 5, 100],
    [0, 1, 2, 1, 2, 3],
  );
  return keepMastOnTorso(
    stripMesh([stand, sleeve, roof], G.Lower),
    arm,
    80,
    [1, 20, 84],
    1,
  );
}

it('clears only the measured edge of a separate tall mast', () => {
  const fixed = sample();
  expect(fixed.plane.point[0]).toBeGreaterThan(10.4);
  expect(fixed.plane.point[0]).toBeLessThan(11);
  expect(fixed.bounds).toBe(arm.bounds);
  expect(arm.plane.point[0]).toBe(10);
});

it('keeps a broad shoulder, bridging face, gun, hanging arm, or closed print unchanged', () => {
  expect(sample({ edge: 13 })).toBe(arm);
  expect(sample({ start: 72 })).toBe(arm);
  expect(sample({ material: M.Weapon })).toBe(arm);
  expect(sample({ reach: 7 })).toBe(arm);
  expect(sample({ closed: true })).toBe(arm);
});
