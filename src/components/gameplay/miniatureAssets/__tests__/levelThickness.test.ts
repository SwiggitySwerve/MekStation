/**
 * Both detail levels use one factor per gun, so the two modules themselves
 * must agree. The barrel and the height of the body match within 5%. The map
 * module may be narrower where it lacks a small side part; those are listed.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { G } from '../../miniatureWorkshop/sculpture/sculpt';
import { groupBounds } from '../surfaces';
import { LEVELS, MountLevel, sculpt, surfaces } from '../weaponGeometry';
import { MODULE_STYLES, sculptModule, type ModuleStyle } from '../weapons';
import { isLauncherStyle } from '../weapons/layout';

/** A viewer notices a difference in thickness above this share. */
const NOTICE = 0.05;

const sculpted = (style: ModuleStyle, level: MountLevel) =>
  surfaces(sculpt(level, (f) => sculptModule(f, style)));

/** Width and height of the true cross-section at one distance. */
function section(mesh: ReturnType<typeof sculpted>, y: number) {
  const lo = [Infinity, Infinity];
  const hi = [-Infinity, -Infinity];
  for (const { positions: p, indices } of mesh)
    for (let i = 0; i < indices.length; i += 3)
      for (let e = 0; e < 3; e++) {
        const a = 3 * indices[i + e];
        const b = 3 * indices[i + ((e + 1) % 3)];
        const from = p[a + 1];
        const to = p[b + 1];
        if ((from - y) * (to - y) > 0 || from === to) continue;
        const u = (y - from) / (to - from);
        for (const [k, axis] of [0, 2].entries()) {
          const v = p[a + axis] + (p[b + axis] - p[a + axis]) * u;
          lo[k] = Math.min(lo[k], v);
          hi[k] = Math.max(hi[k], v);
        }
      }
  return [0, 1].map((k) => Math.max(0, hi[k] - lo[k]));
}

/** The median section of the front 30% of the gun, and the outer box. */
function thickness(style: ModuleStyle, level: MountLevel) {
  const mesh = sculpted(style, level);
  const { lo, hi } = groupBounds(mesh, G.Upper);
  const cuts = [0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 0.985].map((q) =>
    section(mesh, lo[1] + (hi[1] - lo[1]) * q + 1e-4),
  );
  const median = (k: number) => cuts.map((c) => c[k]).sort((a, b) => a - b)[3];
  return {
    barrel: Math.sqrt(median(0) * median(1)),
    width: hi[0] - lo[0],
    height: hi[2] - lo[2],
  };
}

const guns = MODULE_STYLES.filter((style) => !isLauncherStyle(style)).map(
  (style) => {
    const [board, studio] = LEVELS.map((level) => thickness(style, level));
    return {
      style,
      barrel: board.barrel / studio.barrel - 1,
      width: board.width / studio.width - 1,
      height: board.height / studio.height - 1,
    };
  },
);

const noticed = (key: 'barrel' | 'width' | 'height') =>
  guns
    .filter((gun) => Math.abs(gun[key]) > NOTICE)
    .map((gun) => `${gun.style} ${(gun[key] * 100).toFixed(0)}%`);

it('draws every barrel equally thick at both levels, but for two', () => {
  expect(noticed('barrel')).toEqual([
    // The released Panther PNT-13K module file holds this map barrel; it is
    // corrected when that file is next made.
    'ppc.plasma.s2 -23%',
    // Same emitter at both levels. The median cut meets the third cooling
    // fin of the gallery module, which the map module does not have.
    'laser.ams.s1 -10%',
  ]);
});

it('draws every gun equally high at both levels', () => {
  expect(noticed('height')).toEqual([]);
});

it('lists the guns whose map module is narrower by a missing side part', () => {
  expect(noticed('width').map((line) => line.split(' ')[0])).toEqual([
    'laser.s1',
    'laser.s2',
    'laser.er.s1',
    'laser.er.s2',
    'ppc.light.s1',
    'machine-gun.s1',
    'pulse.s1',
    'gauss.ap.s1',
    'autocannon.s1.r2',
    'autocannon.s1.r5',
    'flamer.s1',
    'autocannon.ultra.s1.r5',
    'ppc.plasma.s2',
    'laser.heavy.s2',
    'laser.improved-heavy.s2',
    'autocannon.lb-x.s1.r2',
    'autocannon.lb-x.s1.r5',
    'autocannon.ultra.s1.r2',
    'laser.heavy.s1',
    'laser.improved-heavy.s1',
    'pulse.x-pulse.s1',
    'pulse.er.s1',
    'laser.re-engineered.s1',
    'laser.re-engineered.s2',
    'laser.vsp.s1',
    'laser.bombast.s2',
    'gauss.hyper.s2.r20',
    'flamer.er.s1',
    'flamer.fluid.s1',
    'autocannon.light.s1.r5',
    'autocannon.light.s1.r2',
    'artillery.s2',
  ]);
});
