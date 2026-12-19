import { type IMechPart } from '../../../tabletop/mechKitParts';
/** @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md */
import { bounds, section, top, getBox as get } from '../geometry.test-helpers';
import { hunchbackStudy } from '../hunchback';
import { urbanmechStudy } from '../urbanmech';

const volume = (parts: readonly IMechPart[], prefix: string) =>
  parts
    .filter((p) => p.id.endsWith(prefix))
    .reduce((sum, p) => sum + p.size[0] * p.size[1] * p.size[2], 0);

describe('UrbanMech study', () => {
  const parts = urbanmechStudy();
  const bare = urbanmechStudy(false);

  it('steps the cockpit lid inward like a dome above the can', () => {
    const widths = [29, 31, 33, 35].map((z) => {
      const [[l, r]] = section(parts, 0, z);
      return r - l;
    });
    expect(widths).toEqual([18, 16, 14, 10]);
    // The mast is the only thing above the lid, set off the centre line.
    const [[mastL, mastR]] = section(parts, 0, top(parts) - 1);
    expect(mastR).toBeLessThan(0);
    expect(mastR - mastL).toBeLessThanOrEqual(3);
  });

  it('hangs a thin left arm and a heavy right housing clear of the hoops', () => {
    const spans = section(parts, 0, 18);
    expect(spans).toHaveLength(3);
    const [left, , right] = spans;
    expect(left[1] - left[0]).toBe(3);
    expect(right[1] - right[0]).toBe(8);
    const arm = (side: number) =>
      parts
        .filter((p) => side * p.center[0] > 11)
        .reduce((sum, p) => sum + p.size[0] * p.size[1] * p.size[2], 0);
    expect(arm(1) / arm(-1)).toBeGreaterThan(3);
  });

  it('keeps a squat stance with daylight between short legs', () => {
    expect(get(parts, 'pelvis').low[2]).toBeLessThanOrEqual(13);
    expect(top(bare) - get(bare, 'pelvis').low[2]).toBeGreaterThan(
      2 * get(bare, 'pelvis').low[2],
    );
    expect(section(parts, 0, 5)).toHaveLength(2);
  });

  it('adds the arm barrels only as removable fittings', () => {
    const reach = (list: readonly IMechPart[], side: number) =>
      Math.max(
        ...list
          .map(bounds)
          .filter((b) => side * b.low[0] >= 11)
          .map((b) => b.high[1]),
      );
    expect(reach(bare, 1)).toBe(get(bare, 'housing-r').high[1]);
    expect(reach(parts, 1)).toBeGreaterThan(reach(bare, 1) + 4);
    expect(reach(bare, -1)).toBe(6);
    expect(reach(parts, -1)).toBe(10);
  });
});

describe('Hunchback study', () => {
  const parts = hunchbackStudy();
  const bare = hunchbackStudy(false);

  it('carries one tall block over the right shoulder and nothing opposite', () => {
    const crown = section(bare, 0, 42);
    expect(crown).toEqual([[1, 13]]);
    const [[l, r]] = section(bare, 0, top(bare) - 1);
    expect(l).toBeGreaterThan(0);
    expect(r).toBeLessThan(12);
    // It pitches past the chest so its face can carry the right-torso mount.
    expect(get(bare, 'hump-front').high[1]).toBeGreaterThan(
      get(bare, 'torso').high[1],
    );
  });

  it('tucks the head low and forward on the left breast', () => {
    const head = get(parts, 'head');
    expect(head.high[0]).toBeLessThan(0);
    expect(head.high[2]).toBeLessThan(get(parts, 'pad-l').high[2]);
    expect(head.high[2]).toBeLessThan(get(parts, 'accent-0').low[2]);
    expect(get(parts, 'eye').high[1]).toBeGreaterThan(
      get(parts, 'torso').high[1] + 5,
    );
  });

  it('leaves the hump face clear in the bare frame and recesses the bore', () => {
    const face = get(bare, 'hump-front');
    const blocking = bare
      .map(bounds)
      .filter(
        (b) =>
          b.low[1] >= face.high[1] &&
          b.high[0] > face.low[0] &&
          b.low[0] < face.high[0] &&
          b.high[2] > face.low[2] &&
          b.low[2] < face.high[2],
      );
    expect(blocking).toEqual([]);
    const bore = get(parts, 'accent-1');
    expect(bore.low[1]).toBe(face.high[1]);
    expect(get(parts, 'lip-top').high[1]).toBeGreaterThan(bore.high[1]);
  });

  it('swings a heavier right fist lower than the left', () => {
    expect(volume(parts, '-r')).toBeGreaterThan(volume(parts, '-l') * 0.9);
    expect(get(parts, 'hand-r').low[2]).toBeLessThan(
      get(parts, 'hand-l').low[2],
    );
    const fist = (s: string) =>
      ['hand-', 'knuckles-'].reduce((sum, id) => {
        const p = parts.find((x) => x.id === id + s)!;
        return sum + p.size[0] * p.size[1] * p.size[2];
      }, 0);
    expect(fist('r')).toBeGreaterThan(fist('l'));
  });

  it('stands taller and broader than the UrbanMech', () => {
    const city = urbanmechStudy(false);
    expect(top(bare)).toBeGreaterThan(top(city) + 3);
    expect(get(bare, 'torso').part.size[0]).toBeGreaterThan(
      get(city, 'torso').part.size[0],
    );
  });
});
