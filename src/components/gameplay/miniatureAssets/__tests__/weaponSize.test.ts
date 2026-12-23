/**
 * One size per weapon and weight class of the mech.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { boardScaleFactor } from '../../battleMiniatures/boardScale';
import { MODULE_STYLES } from '../weapons';
import { isLauncherStyle } from '../weapons/layout';
import { gunFactors, weightStep, WEAPON_SIZES } from '../weaponSize';
import { weaponModuleStyle } from '../weaponStyle';

const map = (style: (typeof MODULE_STYLES)[number], tonnage: number) => {
  const { across, along } = gunFactors(style, { tonnage });
  const scale = boardScaleFactor(tonnage);
  return [across * scale, along * scale];
};

describe('weapon size table', () => {
  it('has an entry for every style the app can draw', () => {
    expect(Object.keys(WEAPON_SIZES.styles).sort()).toEqual(
      [...MODULE_STYLES].sort(),
    );
    for (const style of MODULE_STYLES) {
      const size = gunFactors(style, { tonnage: 55 });
      expect(size.across).toBeGreaterThan(0);
      expect(size.along).toBeGreaterThan(0);
      // Every launcher, of one round too, has a table opening.
      expect(size.mouth !== undefined).toBe(isLauncherStyle(style));
    }
  });

  it.each([
    [10, 0],
    [15, 0],
    [20, 0],
    [35, 0],
    [36, 1],
    [40, 1],
    [55, 1],
    [57, 2],
    [60, 2],
    [75, 2],
    [77, 3],
    [80, 3],
    [100, 3],
    [101, 4],
    [135, 4],
  ])('puts %i t in step %i', (tonnage, step) => {
    expect(weightStep(tonnage)).toBe(step);
  });

  it.each([0, -5, NaN, Infinity])('has no size for a tonnage of %p', (t) => {
    expect(() => gunFactors('laser.s3', { tonnage: t })).toThrow(/tonnage/);
  });

  it('draws one map size within a class, whatever the tonnage', () => {
    for (const style of MODULE_STYLES) {
      const [a, b] = map(style, 20);
      const [c, d] = map(style, 35);
      expect(c).toBeCloseTo(a, 9);
      expect(d).toBeCloseTo(b, 9);
    }
  });

  it('follows the rule from the numbers in the data', () => {
    const { gun, step, tube, styles, length } = WEAPON_SIZES;
    expect(map('laser.s3', 65)[0]).toBeCloseTo(gun * step ** 2, 9);
    expect(map('laser.s3', 65)[1]).toBeCloseTo(length * step ** 2, 9);
    const pulse = styles['pulse.s2'].factor!;
    expect(map('pulse.s2', 25)[0]).toBeCloseTo(gun * pulse, 9);
    const lrm = styles['missile.lrm.s3.r20'];
    expect(map('missile.lrm.s3.r20', 90)[0]).toBeCloseTo(
      ((tube.lrm * step ** 3) / lrm.mouth!) * (lrm.box ?? 1),
      9,
    );
    expect(map('missile.lrm.s3.r20', 90)[1]).toBeCloseTo(length * step ** 3, 9);
    expect(
      gunFactors('missile.lrm.s3.r20', { tonnage: 90 }).mouth! *
        boardScaleFactor(90),
    ).toBeCloseTo(tube.lrm * step ** 3, 9);
  });

  it('takes changed numbers and length overrides from the data alone', () => {
    const data = {
      ...WEAPON_SIZES,
      gun: 1,
      step: 2,
      styles: {
        ...WEAPON_SIZES.styles,
        'laser.s3': { kind: 'gun' as const, length: { heavy: 3 } },
      },
      mechLength: { probe: { 'laser.s3': 5 } },
    };
    const scale = boardScaleFactor(65);
    const size = gunFactors('laser.s3', { tonnage: 65 }, data);
    expect(size.across * scale).toBeCloseTo(4, 9);
    expect(size.along * scale).toBeCloseTo(3, 9);
    const owned = gunFactors(
      'laser.s3',
      { tonnage: 65, chassisId: 'probe' },
      data,
    );
    expect(owned.along * scale).toBeCloseTo(5, 9);
    expect(owned.across).toBe(size.across);
  });
});

describe('relabelled weapons', () => {
  // Every id form the data holds, alone and as a roster row knows it.
  it.each([
    'light-blazer-registry',
    'light-blazer',
    'Light Blazer',
    'Light Blazer (R)',
    'LightBlazer',
    'ISLightBlazer',
    'ISLightBlazerr',
    'IS Light Blazer',
    'Light Blazer [IS]',
    'isrischyperlaser-registry',
    'risc-hyper-laser',
    'RISC Hyper Laser',
    'ISRISCHyperLaser',
    'IS RISC Hyper Laser',
    'RISC Hyper Laser [IS]',
    'RISCHyperLaser',
    'rischyperlaser',
  ])('draws %s with the module the table names', (equipmentId) => {
    expect(weaponModuleStyle({ equipmentId, name: equipmentId })).toBe(
      'laser.s3',
    );
  });

  it.each(['Light Blazer', 'RISC Hyper Laser'])(
    'knows %s by its name under a roster row id',
    (name) => {
      expect(weaponModuleStyle({ equipmentId: 'row-7', name })).toBe(
        'laser.s3',
      );
    },
  );

  it.each([
    ['binary-laser-blazer-cannon', 'Blazer Cannon', 'laser.blazer.s3'],
    ['medium-laser', 'Medium Laser', 'laser.s2'],
  ])('leaves %s alone', (equipmentId, name, style) => {
    expect(weaponModuleStyle({ equipmentId, name })).toBe(style);
  });
});
