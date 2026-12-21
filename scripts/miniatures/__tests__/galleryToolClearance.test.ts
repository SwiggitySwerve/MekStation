/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { continuousToolClearance } from '../gallery/toolClearance';

function face(group: G, points: number[]): IMiniatureSurface {
  return {
    group,
    material: M.Armor,
    positions: Float32Array.from(points),
    normals: new Float32Array(9),
    indices: Uint32Array.from([0, 1, 2]),
  };
}
const leg = face(G.Lower, [2, 0, 0, 3, 0, 0, 2, 0.5, 0]);
const blade = (x: number) => face(G.Upper, [x, -2, 0, x, 2, 0, x + 1, 0, 0]);

it('bounds the whole turn by the nearest edge, including a blade with all three vertices outside the leg', () => {
  expect(continuousToolClearance([leg], [blade(4)])).toBeCloseTo(1);
  expect(continuousToolClearance([leg], [blade(3)])).toBeLessThanOrEqual(0);
  expect(continuousToolClearance([leg], [blade(2.9)])).toBeLessThan(0);
});

it('clips long sloping faces at shared heights and ignores upper body parts and unrelated bands', () => {
  const sloping = face(G.Lower, [1, 0, 0, 1, 1, 0, 11, 0, 1]);
  expect(
    continuousToolClearance([sloping, blade(20)], [blade(4)]),
  ).toBeGreaterThan(1);
  const across = face(G.Upper, [2, -2, -1, 2, 2, 1, 3, 1, 1]);
  expect(continuousToolClearance([leg], [across])).toBeLessThan(0);
});

it('reports a vertical gap only after validating even the disjoint faces', () => {
  const raised = face(G.Upper, [-1, -1, 3, 1, -1, 3, 0, 1, 5]);
  expect(continuousToolClearance([leg], [raised])).toBe(3);
  const malformed = { ...raised, indices: Uint32Array.from([0, 1, 3]) };
  expect(continuousToolClearance([leg], [malformed])).toBe(0);
  expect(
    continuousToolClearance(
      [leg],
      [{ ...raised, indices: Uint32Array.of(0, 1) }],
    ),
  ).toBe(0);
});

it('never proves clearance from a face enclosing the yaw axis or from missing or invalid geometry', () => {
  const around = face(G.Upper, [-20, -20, 0, 20, -20, 0, 0, 20, 0]);
  expect(continuousToolClearance([leg], [around])).toBeLessThanOrEqual(0);
  expect(continuousToolClearance([], [blade(4)])).toBe(0);
  expect(continuousToolClearance([leg], [])).toBe(0);
  expect(continuousToolClearance([leg], [blade(NaN)])).toBe(0);
  expect(continuousToolClearance([leg], [leg])).toBe(0);
});
