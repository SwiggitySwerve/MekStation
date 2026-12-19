/** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import { projectTabletopVertex } from '../../../HexMapDisplay/tabletopProjection';
import {
  MechPartGroup as Group,
  MechPartMaterial as M,
  type IMechPart,
} from '../../mechKitParts';
import {
  MechPosture,
  placeOnGround,
  type IMechPose,
} from '../../mechMeshGround';
import { roundedSurfaces } from '../roundedSurface';

const pad: IMechPart = {
  id: 'shoulder-l',
  bevel: 0,
  center: [3, 5, 9],
  size: [12, 10, 8],
  group: Group.Upper,
  material: M.Armor,
};
const pose: IMechPose = {
  headingSteps: 0,
  twistSteps: 0,
  posture: MechPosture.Standing,
};
function build(parts: IMechPart[], p = pose) {
  return roundedSurfaces(placeOnGround(parts, p, projectTabletopVertex), true);
}
it('uses a continuous round shoulder and interpolated normals, keeping the anchor faces in place', () => {
  const [s] = build([pad]);
  const arcs = new Set<number>();
  const axes = [[], [], []] as number[][];
  for (let k = 0; k < s.positions.length; k += 3) {
    const n = s.normals.subarray(k, k + 3);
    expect(Math.hypot(...n)).toBeCloseTo(1, 4);
    if (n[0] > 0 && n[1] > 0 && Math.abs(n[2]) < 0.01) arcs.add(n[0]);
    axes.forEach((a, j) => a.push(s.positions[k + j]));
  }
  expect(arcs.size).toBeGreaterThanOrEqual(4);
  expect(axes.map((a) => [Math.min(...a), Math.max(...a)])).toEqual([
    [-3, 9],
    [-10, 0],
    [5, 13],
  ]);
  expect(s.indices.length % 3).toBe(0);
  expect(Math.max(...s.indices)).toBeLessThan(s.positions.length / 3);
});
it('rotates the entire fitted group with torso twist without spinning the feet', () => {
  const pieces = [pad, { ...pad, id: 'foot', group: Group.Lower }];
  const [a, b] = build(pieces),
    [c, d] = build(pieces, { ...pose, twistSteps: 1 });
  expect(c.positions).not.toEqual(a.positions);
  expect(c.normals).not.toEqual(a.normals);
  expect(d.positions).toEqual(b.positions);
  expect(d.normals).toEqual(b.normals);
});
it('keeps a barrel round along forward Y, including its rear-mounted version', () => {
  const [s] = build([
    {
      ...pad,
      id: 'fit/barrel/spar',
      size: [2, 11, 2],
      center: [0, 0, 3],
      material: M.Weapon,
    },
  ]);
  let count = 0;
  for (let i = 0; i < s.positions.length; i += 3) {
    if (Math.abs(s.normals[i + 1]) > 0.001) continue;
    count++;
    expect(Math.hypot(s.positions[i], s.positions[i + 2] - 3)).toBeCloseTo(
      1,
      3,
    );
  }
  expect(count).toBeGreaterThan(16);
});
