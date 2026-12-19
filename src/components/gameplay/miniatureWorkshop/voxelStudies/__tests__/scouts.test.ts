import {
  MechPartMaterial,
  type IMechPart,
} from '../../../tabletop/mechKitParts';
/** @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md */
import { bounds, section, getBox as get } from '../geometry.test-helpers';
import { jennerStudy } from '../jenner';
import { locustStudy } from '../locust';

function extent(parts: readonly IMechPart[]) {
  const boxes = parts.map(bounds);
  return {
    halfWidth: Math.max(...boxes.map((b) => b.high[0])),
    height: Math.max(...boxes.map((b) => b.high[2])),
  };
}

describe.each([
  ['locust', locustStudy],
  ['jenner', jennerStudy],
])('%s scout body', (_, study) => {
  it('keeps the bare frame free of barrels ahead of its pod faces', () => {
    const bare = study(false);
    const ids = new Set(bare.map((p) => p.id));
    expect(ids.has('accent-0')).toBe(false);
    for (const side of ['l', 'r']) {
      const face = get(bare, 'housing-' + side);
      const [x0, x1] = [face.low[0], face.high[0]];
      const ahead = bare
        .map(bounds)
        .filter(
          (b) => b.low[1] >= face.high[1] && b.high[0] > x0 && b.low[0] < x1,
        );
      expect(ahead).toEqual([]);
    }
    // The gallery preview adds parts in front of both pod faces.
    const dressed = study(true);
    expect(dressed.length).toBeGreaterThan(bare.length);
    expect(get(dressed, 'accent-0').part.material).toBe(
      MechPartMaterial.Weapon,
    );
  });

  it('folds each leg back at the hock, behind the toes', () => {
    const parts = study(false);
    const [[, hockFront]] = section(parts, 1, 13);
    const [[, toeFront]] = section(parts, 1, 1);
    expect(hockFront).toBeLessThan(0);
    expect(toeFront).toBeGreaterThan(8);
  });
});

it('gives the Locust a narrow, tall stance with its stub pods hugging the hull', () => {
  const parts = locustStudy(false);
  const { halfWidth, height } = extent(parts);
  expect(halfWidth).toBeLessThanOrEqual(12);
  expect(height / (halfWidth * 2)).toBeGreaterThan(1.5);
  // Long bird legs: the hips sit above the midpoint of the figure.
  expect(get(parts, 'pelvis').low[2]).toBeGreaterThan(height / 2);
  // At pod height the hull and both pods read as one shape.
  expect(section(parts, 0, 30)).toHaveLength(1);
  // Daylight between the legs from toe to hock.
  for (const z of [1, 8, 14]) expect(section(parts, 0, z)).toHaveLength(2);
});

it('gives the Jenner a low, wide outrider stance with pods held clear of the hull', () => {
  const parts = jennerStudy(false);
  const { halfWidth, height } = extent(parts);
  expect(halfWidth).toBeGreaterThanOrEqual(25);
  expect(height / (halfWidth * 2)).toBeLessThan(0.75);
  expect(get(parts, 'torso').part.size[0]).toBeGreaterThan(
    get(locustStudy(false), 'torso').part.size[0],
  );
  // Pods hang out to each side with open space before the hips.
  const spans = section(parts, 0, 20);
  expect(spans).toHaveLength(3);
  const [left, middle, right] = spans;
  expect(middle[0] - left[1]).toBeGreaterThanOrEqual(4);
  expect(right[0] - middle[1]).toBeGreaterThanOrEqual(4);
  // Splayed feet leave a wide gap under the pelvis.
  const [[, leftFoot], [rightFoot]] = section(parts, 0, 1);
  expect(rightFoot - leftFoot).toBeGreaterThanOrEqual(16);
});
