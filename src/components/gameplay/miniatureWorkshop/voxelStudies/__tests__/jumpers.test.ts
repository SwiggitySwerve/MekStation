import {
  MechPartGroup,
  MechPartMaterial,
  type IMechPart,
} from '../../../tabletop/mechKitParts';
/** @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md */
import { bounds, section, top, getBox as box } from '../geometry.test-helpers';
import { phoenixHawkStudy } from '../phoenixHawk';
import { shadowHawkStudy } from '../shadowHawk';

const { Upper, Lower } = MechPartGroup;

describe.each([
  ['phoenix hawk', phoenixHawkStudy],
  ['shadow hawk', shadowHawkStudy],
])('%s voxel study', (_name, study) => {
  it('carries the required anatomy and keeps previews removable', () => {
    const full = study(true);
    const bare = study(false);
    const group = (id: string) => full.find((p) => p.id === id)?.group;
    for (const s of ['l', 'r']) {
      expect(box(bare, 'foot-' + s).low[2]).toBe(0);
      for (const id of ['foot', 'shin', 'joint', 'thigh'])
        expect(group(id + '-' + s)).toBe(Lower);
      for (const id of ['forearm', 'housing'])
        expect(group(id + '-' + s)).toBe(Upper);
    }
    expect(
      full
        .filter((p) => p.id.startsWith('foot-'))
        .map((p) => p.id)
        .sort(),
    ).toEqual(['foot-l', 'foot-r']);
    expect(group('pelvis')).toBe(Lower);
    for (const id of [
      'torso',
      'head',
      'eye',
      'glint',
      'visor',
      'accent-0',
      'accent-1',
      'accent-2',
    ])
      expect(group(id)).toBe(Upper);
    const torso = box(bare, 'torso');
    expect(torso.low[0]).toBe(-torso.high[0]!);
    expect(torso.high[0]! - torso.low[0]!).toBeGreaterThanOrEqual(18);
    // The bare frame is a strict subset; no weapon-painted part leaves the arms bare.
    expect(full).toEqual(expect.arrayContaining(bare as IMechPart[]));
    expect(full.length).toBeGreaterThan(bare.length);
    for (const s of ['l', 'r']) {
      const face = box(bare, 'housing-' + s).high[1]!;
      expect(
        bare.some(
          (p) =>
            bounds(p).low[1] === face &&
            p.material === MechPartMaterial.Weapon &&
            Math.abs(p.center[0]) > 10,
        ),
      ).toBe(false);
    }
  });
});

describe('a contrasting pair', () => {
  const hawk = phoenixHawkStudy(false);
  const shadow = shadowHawkStudy(false);

  it('stands the phoenix hawk tall and upright with nacelles clear of the hood', () => {
    expect(top(hawk)).toBeGreaterThanOrEqual(46);
    // The chest rises straight above the hips.
    expect(box(hawk, 'torso').part.center[1]).toBe(
      box(hawk, 'pelvis').part.center[1],
    );
    // Two upright nacelle tips flank the head with daylight between them.
    const crown = section(hawk, 0, 40);
    expect(crown).toHaveLength(3);
    expect(crown[1]).toEqual([-5, 5]);
    const nacelle = box(hawk, 'nacelle-r');
    expect(nacelle.high[2]! - nacelle.low[2]!).toBeGreaterThan(
      3 * (nacelle.high[0]! - nacelle.low[0]!),
    );
    expect(nacelle.high[2]).toBeGreaterThan(box(hawk, 'pad-rim-r').high[2]!);
    // Swept vanes step outward and upward behind the shoulders.
    expect(box(hawk, 'vane-tip-r').high[2]).toBeGreaterThan(
      box(hawk, 'vane-r').high[2]!,
    );
    expect(box(hawk, 'vane-tip-r').high[1]).toBeLessThan(
      box(hawk, 'shoulder-r').low[1]!,
    );
  });

  it('drives the shadow hawk low and forward behind a wide, flat pack', () => {
    expect(top(shadow)).toBeLessThanOrEqual(38);
    expect(top(hawk) - top(shadow)).toBeGreaterThanOrEqual(9);
    // The hull leads the hips and the head sits on the hull with no neck.
    expect(
      box(shadow, 'torso').high[1]! - box(shadow, 'pelvis').high[1]!,
    ).toBeGreaterThanOrEqual(7);
    expect(box(shadow, 'head').low[2]).toBe(box(shadow, 'torso').high[2]);
    expect(box(shadow, 'brow').high[1]).toBeGreaterThan(
      box(shadow, 'eye').high[1]!,
    );
    // Knees step ahead of the shins; forearms reach ahead of the prow.
    expect(box(shadow, 'joint-r').high[1]).toBeGreaterThan(
      box(shadow, 'shin-r').high[1]!,
    );
    expect(box(shadow, 'housing-r').high[1]).toBeGreaterThan(
      box(shadow, 'prow').high[1]!,
    );
    const pack = box(shadow, 'pack');
    expect(pack.high[0]! - pack.low[0]!).toBeGreaterThan(
      2 * (pack.high[2]! - pack.low[2]!),
    );
    expect(
      shadow.some((p) => p.id === 'nozzle-r' || p.id === 'thruster-r'),
    ).toBe(false);
    const fitted = shadowHawkStudy(true);
    expect(box(fitted, 'nozzle-r').high[1]).toBeLessThan(
      box(fitted, 'thruster-r').high[1]!,
    );
    expect(box(fitted, 'nozzle-r').high[2]).toBe(
      box(fitted, 'thruster-r').low[2],
    );
    // A wide stance: open daylight between the boots and under the hips.
    expect(section(shadow, 0, 1)).toEqual([
      [-12, -4],
      [4, 12],
    ]);
  });

  it('places the shadow hawk shoulder previews on the pads', () => {
    const full = shadowHawkStudy(true);
    const pad = (s: string) => box(full, 'pad-' + s).high[2];
    expect(box(full, 'cannon-mount').low[2]).toBe(pad('l'));
    expect(box(full, 'rack').low[2]).toBe(pad('r'));
    expect(box(full, 'cannon-muzzle').high[1]).toBeGreaterThan(
      box(full, 'housing-l').high[1]!,
    );
  });
});
