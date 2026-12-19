import {
  MechPartGroup,
  MechPartMaterial,
  type IMechPart,
} from '../../../tabletop/mechKitParts';
import { awesomeStudy } from '../awesome';
import { battlemasterStudy } from '../battlemaster';
/** @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md */
import { section, top, getBox as get } from '../geometry.test-helpers';

// Merged spans along one axis of a line through the model at fixed (a, b).
const line = (
  parts: readonly IMechPart[],
  axis: 0 | 1,
  at: number,
  z: number,
) => section(parts, axis, z, at);

describe.each([
  ['awesome', awesomeStudy],
  ['battlemaster', battlemasterStudy],
] as const)('%s study', (_name, study) => {
  it('keeps the bare frame free of stock hardware and fronts both arm housings', () => {
    const bare = study(false);
    const fitted = study(true);
    expect(fitted.slice(0, bare.length)).toEqual(bare);
    expect(fitted.length).toBeGreaterThan(bare.length);
    for (const side of ['l', 'r']) {
      expect(get(bare, 'housing-' + side).high[1]).toBeGreaterThan(
        get(bare, 'forearm-' + side).high[1]!,
      );
      expect(get(bare, 'foot-' + side).low[2]).toBe(0);
      expect(get(bare, 'foot-' + side).part.group).toBe(MechPartGroup.Lower);
    }
    expect(bare.filter((p) => p.id.startsWith('foot-'))).toHaveLength(2);
    expect(new Set(bare.map((p) => p.material))).toEqual(
      new Set(Object.values(MechPartMaterial)),
    );
  });
});

it('sets a low, wide bunker against a tall, narrow tower', () => {
  const awesome = awesomeStudy(false);
  const battlemaster = battlemasterStudy(false);
  expect(top(awesome)).toBeLessThanOrEqual(41);
  expect(top(battlemaster)).toBeGreaterThanOrEqual(51);
  expect(get(awesome, 'torso').part.size[0]).toBeGreaterThan(
    get(battlemaster, 'torso').part.size[0],
  );
  expect(get(battlemaster, 'torso').part.size[2]).toBeGreaterThan(
    get(awesome, 'torso').part.size[2],
  );
});

it('sinks the Awesome helm between neck guards that rise past it', () => {
  const parts = awesomeStudy(false);
  const head = get(parts, 'head');
  // Across the helm: guard, daylight, helm, daylight, guard.
  const spans = line(parts, 0, 0, 37);
  expect(spans).toHaveLength(3);
  expect(spans[1]).toEqual([head.low[0], head.high[0]]);
  expect(spans[0]![1]).toBeLessThan(head.low[0]!);
  expect(spans[2]![0]).toBeGreaterThan(head.high[0]!);
  expect(top(parts)).toBeGreaterThan(head.high[2]!);
  // The shoulders stay below the head, so the guard frames it from above.
  expect(get(parts, 'pad-r').high[2]).toBeLessThan(head.high[2]!);
});

it('glazes the Battlemaster bridge across most of its forward face', () => {
  const parts = battlemasterStudy(false);
  const head = get(parts, 'head');
  const eye = get(parts, 'eye');
  const torso = get(parts, 'torso');
  expect(eye.high[0]! - eye.low[0]!).toBeGreaterThanOrEqual(
    0.75 * (head.high[0]! - head.low[0]!),
  );
  expect(eye.low[1]).toBeGreaterThan(torso.high[1]!);
  // Two mullions stand proud of the glass, splitting it into three panes.
  expect(line(parts, 0, 12.5, 47)).toEqual([
    [-3, -2],
    [2, 3],
  ]);
});

it('gives each body its own feet', () => {
  // Awesome: three split toes per pad. Battlemaster: one capped toe.
  expect(line(awesomeStudy(false), 0, 7.5, 1)).toHaveLength(6);
  const bm = battlemasterStudy(false);
  const awesome = awesomeStudy(false);
  const ratio = (parts: readonly IMechPart[]) => {
    const [w, d] = get(parts, 'foot-r').part.size;
    return d / w;
  };
  expect(ratio(bm)).toBeGreaterThan(1.5);
  expect(ratio(awesome)).toBeLessThan(1.5);
  // Battlemaster strides; the Awesome stands square.
  expect(get(bm, 'foot-l').low[1]).toBeGreaterThan(get(bm, 'foot-r').low[1]!);
  expect(get(awesome, 'foot-l').low[1]).toBe(get(awesome, 'foot-r').low[1]);
});
