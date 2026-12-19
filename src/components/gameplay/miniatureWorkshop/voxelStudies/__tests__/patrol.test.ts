import {
  MechPartMaterial,
  type IMechPart,
} from '../../../tabletop/mechKitParts';
import { workshopRoster } from '../../catalog';
/** @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md */
import { section as spans, top } from '../geometry.test-helpers';
import { griffinStudy } from '../griffin';
import { wolverineStudy } from '../wolverine';

const get = (parts: readonly IMechPart[], id: string) =>
  parts.find((p) => p.id === id)!;

const halfWidth = (parts: readonly IMechPart[]) =>
  Math.max(...parts.map((p) => Math.abs(p.center[0]!) + p.size[0]! / 2));
// How far the head leads the chest in a side view.
const prow = (parts: readonly IMechPart[], head: number, chest: number) =>
  spans(parts, 1, head).at(-1)![1]! - spans(parts, 1, chest).at(-1)![1]!;

const griffin = griffinStudy(false);
const wolverine = wolverineStudy(false);

describe('Griffin and Wolverine voxel studies', () => {
  it('pairs a tall narrow runner with a squat broad brawler', () => {
    expect(top(griffin) - top(wolverine)).toBeGreaterThanOrEqual(8);
    expect(halfWidth(wolverine) - halfWidth(griffin)).toBeGreaterThanOrEqual(4);
  });

  it('hangs the Griffin arms free while the Wolverine shoulders wall the chest', () => {
    const lean = spans(griffin, 0, 30);
    expect(lean).toHaveLength(3);
    expect(lean[1]).toEqual([-7, 7]);
    const wall = spans(wolverine, 0, 30);
    expect(wall).toHaveLength(1);
    expect(wall[0]![1]! - wall[0]![0]!).toBeGreaterThanOrEqual(44);
  });

  it('leads with a Griffin beak and a wide, low Wolverine cowl', () => {
    expect(prow(griffin, 44, 36)).toBeGreaterThanOrEqual(5);
    expect(prow(wolverine, 37, 28)).toBeLessThanOrEqual(3);
    const gHead = get(griffin, 'head');
    const wHead = get(wolverine, 'head');
    expect(wHead.size[0]).toBeGreaterThanOrEqual(1.5 * gHead.size[0]);
    expect(wHead.size[2]).toBeLessThan(gHead.size[2]);
  });

  it('strides the Griffin on narrow feet and plants the Wolverine wide', () => {
    const stride = (parts: readonly IMechPart[]) =>
      get(parts, 'foot-l').center[1] - get(parts, 'foot-r').center[1];
    expect(stride(griffin)).toBe(6);
    expect(stride(wolverine)).toBe(2);
    expect(get(griffin, 'foot-r').size[0]).toBe(5);
    expect(get(wolverine, 'foot-r').size[0]).toBe(8);
  });

  it.each([
    ['griffin-grf-1n', griffinStudy],
    ['wolverine-wvr-6r', wolverineStudy],
  ] as const)(
    '%s adds only removable previews to the bare frame',
    (id, make) => {
      const bare = make(false);
      const fitted = make(true);
      for (const part of bare) expect(fitted).toContainEqual(part);
      expect(bare.some((p) => p.id === 'accent-0')).toBe(false);
      expect(get(fitted, 'accent-0').material).toBe(MechPartMaterial.Weapon);
      // The gallery accents keep the catalog recipe's paint.
      const recipe = workshopRoster.find((r) => r.referenceId === id)!;
      recipe.accents.forEach(([, paint], i) =>
        expect(get(fitted, 'accent-' + i).material).toBe(paint),
      );
    },
  );
});
