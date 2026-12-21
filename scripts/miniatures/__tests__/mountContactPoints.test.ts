/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { contactPoints, crosses, meshTree } from '../mounts/checks';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

function triangles(vertices: number[]) {
  return meshTree([
    {
      positions: vertices,
      indices: Array.from({ length: vertices.length / 3 }, (_, i) => i),
    },
  ]);
}

const face = [-2, -2, 0, 2, -2, 0, 0, 3, 0];
const blade = [-1, 0, -1, 1, 0, -1, 0, 0, 1];

it('preserves the first-hit predicate while recording both sides of a blade piercing a plate', () => {
  const plate = triangles(face),
    tool = triangles(blade);
  for (const [a, b] of [
    [plate, tool],
    [tool, plate],
  ]) {
    expect(crosses(a, b)).toBe(true);
    const points = contactPoints(a, b);
    expect(points.map((p) => p.x).sort()).toEqual([-0.5, 0.5]);
    expect(points.every((p) => p.y === 0 && p.z === 0)).toBe(true);
  }
});

it('visits every intersecting leaf and rejects overlapping bounds without a piercing edge', () => {
  const repeated = (v: number[]) =>
    triangles(
      Array.from({ length: 12 }, (_, i) =>
        v.map((x, d) => (d % 3 === 0 ? x + 10 * i : x)),
      ).flat(),
    );
  const plates = repeated(face);
  const tools = repeated(blade);
  const miss = repeated(blade.map((v, d) => (d % 3 === 0 ? v + 1.9 : v)));
  expect(crosses(plates, tools)).toBe(true);
  expect(crosses(plates, miss)).toBe(false);
  expect(contactPoints(plates, tools)).toHaveLength(24);
  expect(contactPoints(plates, miss)).toEqual([]);
  expect(contactPoints(triangles([]), tools)).toEqual([]);
});
