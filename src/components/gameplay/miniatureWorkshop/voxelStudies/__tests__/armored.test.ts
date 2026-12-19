import { MechPartGroup, type IMechPart } from '../../../tabletop/mechKitParts';
/** @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md */
import { bounds, section, getBox as get } from '../geometry.test-helpers';
import { kingCrabStudy } from '../kingCrab';
import { thunderboltStudy } from '../thunderbolt';

const extent = (parts: readonly IMechPart[], axis: number) => [
  Math.min(...parts.map((p) => bounds(p).low[axis])),
  Math.max(...parts.map((p) => bounds(p).high[axis])),
];

describe('king crab study', () => {
  const parts = kingCrabStudy(false);

  it('sits low and wide with daylight between hips and pincers', () => {
    const [left, right] = extent(parts, 0);
    const [, top] = extent(parts, 2);
    expect(right - left).toBeGreaterThan(1.6 * top);
    const waist = section(parts, 0, 16);
    expect(waist).toHaveLength(3);
    const [claw, hips] = waist;
    expect(hips[0] - claw[1]).toBeGreaterThanOrEqual(3);
  });

  it.each(['l', 'r'])(
    'opens the %s pincer around a broad palm seat',
    (side) => {
      const palm = get(parts, 'housing-' + side);
      const [w, , h] = palm.high.map((v, i) => v - palm.low[i]);
      expect(w).toBeGreaterThanOrEqual(10);
      expect(h).toBeGreaterThanOrEqual(6);
      const ahead = parts.filter(
        (p) =>
          bounds(p).low[1] >= palm.high[1] &&
          Math.sign(p.center[0]) === Math.sign(palm.low[0]),
      );
      const jaws = section(ahead, 0, 15);
      expect(jaws).toHaveLength(2);
      const [inner, outer] = jaws;
      const middle = (palm.low[0] + palm.high[0]) / 2;
      expect(inner[1]).toBeLessThanOrEqual(middle - 2);
      expect(outer[0]).toBeGreaterThanOrEqual(middle + 2);
    },
  );

  it('adds the chest cannons and shoulder rack only as a removable preview', () => {
    const bare = new Set(parts.map((p) => p.id));
    const preview = kingCrabStudy(true).filter((p) => !bare.has(p.id));
    expect(preview.map((p) => p.id)).toEqual(
      expect.arrayContaining(['mouth-l', 'mouth-r', 'accent-0']),
    );
    expect(preview.every((p) => p.group === MechPartGroup.Upper)).toBe(true);
  });
});

describe('thunderbolt study', () => {
  const parts = thunderboltStudy(false);

  it('stands taller than wide in a long left-leading stride', () => {
    const [left, right] = extent(parts, 0);
    const [, top] = extent(parts, 2);
    expect(top).toBeGreaterThan(right - left);
    expect(get(parts, 'foot-l').high[1] - get(parts, 'foot-r').high[1]).toBe(6);
  });

  it('carries an uneven upper body with daylight inside both elbows', () => {
    expect(
      get(parts, 'housing-r').high[1] - get(parts, 'housing-l').high[1],
    ).toBeGreaterThanOrEqual(6);
    expect(
      get(parts, 'mantle-r').high[2] - get(parts, 'pad-l').high[2],
    ).toBeGreaterThanOrEqual(2);
    expect(section(parts, 0, 30)).toHaveLength(3);
  });

  it('guards the visor between walls that rise above it', () => {
    const eye = get(parts, 'eye');
    const head = get(parts, 'head');
    for (const side of ['l', 'r']) {
      const wall = get(parts, 'cowl-' + side);
      expect(side === 'l' ? wall.high[0] : wall.low[0]).toBe(
        side === 'l' ? head.low[0] : head.high[0],
      );
      expect(wall.high[2]).toBeGreaterThanOrEqual(eye.high[2] + 2);
    }
    expect(get(parts, 'brow').high[1]).toBeGreaterThan(eye.high[1]);
  });
});
