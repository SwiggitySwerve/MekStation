/** @spec docs/miniature-weapon-mounts.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { firstFace } from './bodyDisplay.test-support';
import { describeBodyLosses } from './bodyLosses.test-support';
import { obstructingParts } from './bodySurface.test-support';

const forearm = '(elbow|frame-axle|housing|keeper|pin|sleeve)';
const foot = '(ankle|bridge|frame-(ankle|hinge)|heel|rocker|toe)';
const shin =
  '(bearing|calf|cheek|cuff|frame-(journal|knee)|greave|guard|hatch|knee|link|' +
  foot +
  ')';

describeBodyLosses('zeus', {
  chassisId: 'zeus-original',
  waist: 53.5,
  panes: [
    'hd-glass-lower',
    'hd-glass-quarter-lt',
    'hd-glass-quarter-rt',
    'hd-glass-skylight-lt',
    'hd-glass-skylight-rt',
    'hd-glass-upper',
  ],
  solidFittings: true,
  missing: [S.LEFT_HAND, S.RIGHT_HAND],
  display: {
    tonnage: 80,
    tests: (read) => {
      it('passes the gallery check for each separate section cut', () => {
        expect(read().checkSections()).toEqual([]);
      });

      it('leaves both tiers of the windshield visible under the crown', () => {
        const hit = firstFace(read().parts);
        for (const x of [-1, 0, 1]) {
          expect(hit([x, 60, 77], [0, -1, 0])).toMatchObject({
            name: 'hd-glass-lower',
            front: true,
          });
          expect(hit([x, 60, 80.5], [0, -1, 0])).toMatchObject({
            name: 'hd-glass-upper',
            front: true,
          });
        }
      });

      // ZEU-6S. The left torso carries one forward and one rear gun.
      it.each([
        ['la-housing', -27.7247, 18.2233, 58.8291, 7.15, 6.28],
        ['ra-housing', 28.0237, 7.2647, 60.6907, 11.81, 9.97],
        ['lt-seat-lt', -11.34, 0.55, 62.8914, 7.32, 6.06],
        ['lt-seat-rear', -9.6417, -0.55, 67.427, 6.77, 5.6],
        ['ct-seat-ct', -2.029, 6, 60.7406, 6.77, 5.6],
      ] as const)(
        'keeps the stock firing path clear at %s',
        (name, x, y, z, width, height) => {
          const { parts } = read();
          const sign = Math.sign(y);
          const depth = Math.abs(y) + 0.001;
          expect(
            obstructingParts(
              parts,
              [x, sign > 0 ? depth : -60, z],
              [width, height, 60 - depth],
            ),
          ).toEqual([]);
          const hit = firstFace(parts);
          for (const dx of [-0.3, 0, 0.3]) {
            const face = hit([x + dx * width, sign * 60, z], [0, -sign, 0]);
            expect(face).toMatchObject({ name, front: true });
            expect(face.distance).toBeCloseTo(60 - Math.abs(y), 3);
          }
        },
      );
    },
  },
  losses: [
    [S.HEAD, /^hd-/],
    [S.LEFT_TORSO, /^l[ta]-/],
    [S.RIGHT_TORSO, /^r[ta]-/],
    [S.LEFT_UPPER_ARM, /^la-/],
    [S.RIGHT_UPPER_ARM, /^ra-/],
    [S.LEFT_FOREARM, RegExp('^la-' + forearm)],
    [S.RIGHT_FOREARM, RegExp('^ra-' + forearm)],
    [S.LEFT_THIGH, /^ll-/],
    [S.RIGHT_THIGH, /^rl-/],
    [S.LEFT_SHIN, RegExp('^ll-' + shin)],
    [S.RIGHT_SHIN, RegExp('^rl-' + shin)],
    [S.LEFT_FOOT, RegExp('^ll-' + foot)],
    [S.RIGHT_FOOT, RegExp('^rl-' + foot)],
  ],
});
