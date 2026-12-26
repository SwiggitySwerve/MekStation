/** @spec docs/miniature-weapon-mounts.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { firstFace } from './bodyDisplay.test-support';
import { describeBodyLosses } from './bodyLosses.test-support';
import { obstructingParts } from './bodySurface.test-support';

const hand = '(digit-pad|finger|frame-palm|hinge|knuckle-guard|palm-cap|thumb)';
const forearm =
  '(bracer|cowl|elbow|forearm|frame-(elbow|mount|return|wrist)|heel-bearing|mount-rim|pivot|sleeve|vambrace|wrist-band|' +
  hand +
  ')';
const foot =
  '(ankle-bearing|anklet|bridge|collar|frame-hinge|heel|outer-lug|rear-collar|saddle|source-sole|stirrup|toe)';
const shin =
  '(achilles|bearing-step|cheek|counterweight|frame-(knuckle|rear-return)|joint-frame-pad|knee-link|kneecap|pastern|pod|rear-crown|rear-pad|rear-step|shield-lip|source-calf|tibia|upright|' +
  foot +
  ')';

describeBodyLosses('awesome', {
  chassisId: 'awesome-original',
  waist: 54.95,
  solidFittings: true,
  display: {
    tonnage: 80,
    tests: (read) => {
      it.each([
        ['lt', -13.35, 70.62, 13.48, 14.76],
        ['rt', 13.35, 70.62, 13.48, 14.76],
        ['ra', 30.74, 56.53, 13.62, 14.86],
      ] as const)(
        'keeps the %s PPC seat visible inside its raised rim',
        (prefix, x, z, depth, start) => {
          const { parts } = read();
          const hit = firstFace(parts);
          const at = (dx: number, dz: number) =>
            hit([x + dx, 50, z + dz], [0, -1, 0]);
          for (const dx of [-2, -1, 0, 1, 2])
            for (const dz of [-2, -1, 0, 1, 2]) {
              const seat = at(dx + 0.08, dz + 0.12);
              expect(seat.name).toBe(prefix + '-frame-mount');
              expect(seat.front).toBe(true);
              expect(50 - seat.distance).toBeCloseTo(depth, 2);
            }
          for (let i = 0; i < 72; i++) {
            const angle = (i * Math.PI) / 36;
            const lip = at(4.42 * Math.cos(angle), 4.42 * Math.sin(angle));
            expect(lip.name).toBe(prefix + '-mount-rim');
            expect(lip.front).toBe(true);
            expect(50 - lip.distance - depth).toBeGreaterThan(0.9);
          }
          expect(
            obstructingParts(parts, [x, start, z], [7.55, 7.29, 19.01]),
          ).toEqual([]);
        },
      );
    },
  },
  panes: ['hd-glass', 'hd-sight-glass'],
  missing: [S.RIGHT_HAND],
  losses: [
    [S.HEAD, /^hd-/],
    [S.LEFT_TORSO, /^l[ta]-/],
    [S.RIGHT_TORSO, /^r[ta]-/],
    [S.LEFT_UPPER_ARM, /^la-/],
    [S.RIGHT_UPPER_ARM, /^ra-/],
    [S.LEFT_FOREARM, RegExp('^la-' + forearm)],
    [S.RIGHT_FOREARM, RegExp('^ra-' + forearm)],
    [S.LEFT_HAND, RegExp('^la-' + hand)],
    [S.LEFT_THIGH, /^ll-/],
    [S.RIGHT_THIGH, /^rl-/],
    [S.LEFT_SHIN, RegExp('^ll-' + shin)],
    [S.RIGHT_SHIN, RegExp('^rl-' + shin)],
    [S.LEFT_FOOT, RegExp('^ll-' + foot)],
    [S.RIGHT_FOOT, RegExp('^rl-' + foot)],
  ],
});
