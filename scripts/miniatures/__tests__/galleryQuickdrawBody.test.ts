/** @spec docs/miniature-weapon-mounts.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { firstFace } from './bodyDisplay.test-support';
import { describeBodyLosses } from './bodyLosses.test-support';
import { obstructingParts } from './bodySurface.test-support';

const hand = '(frame-grip|finger|hand-plate|palm|thumb)';
const forearm =
  '(cuff|elbow|frame-(elbow|forearm|socket|wrist)|gauntlet|hinge|rail|seat|wrist-rim|' +
  hand +
  ')';
const foot = '(ankle|frame-(ankle|foot|stirrup)|heel|instep$|toe)';
const shin =
  '(calf|frame-(knee|piston|shank)|greave|instep-step|knee|shield|shin|tendon-bearing|' +
  foot +
  ')';

describeBodyLosses('quickdraw', {
  chassisId: 'quickdraw-original',
  waist: 59.16,
  panes: ['hd-front-glass', 'hd-left-glass', 'hd-right-glass'],
  solidFittings: true,
  display: {
    tonnage: 60,
    tests: (read) => {
      it('retains the mask around all three visible panes', () => {
        const { parts } = read();
        // A simplified mask pinches at the inner corners of the windows.
        expect(parts.find((p) => p.name === 'hd-mask')?.mesh).toHaveLength(252);
        const hit = firstFace(parts);
        for (const [x, name] of [
          [-6, 'hd-left-glass'],
          [-2, 'hd-front-glass'],
          [3.5, 'hd-right-glass'],
        ] as const) {
          for (const z of [89.5, 91])
            expect(hit([x, 60, z], [0, -1, 0])).toMatchObject({
              name,
              front: true,
            });
        }
      });

      // Seat center, firing direction from the seat, width and height.
      it.each([
        ['la-seat', -40.81, 28.23, 73.02, 6.58, 5.44],
        ['ra-seat', 38.7, 16.046, 68.32, 6.58, 5.44],
        ['lt-bay', -12.49, 12.68, 76.83, 9.19, 7.75],
        ['ct-seat', 0, 13.31, 63.17, 9.03, 6.45],
        ['rt-seat-low', 12.52, -13.96, 67.08, 6.58, 5.44],
        ['rt-seat-high', 12.52, -13.96, 72.96, 6.58, 5.44],
      ] as const)(
        'keeps the full stock firing path clear at %s',
        (name, x, y, z, width, height) => {
          const { parts } = read();
          const sign = Math.sign(y);
          // Start just outside the face, beyond float32 rounding.
          const depth = Math.abs(y) + 0.001;
          expect(
            obstructingParts(
              parts,
              [x, sign > 0 ? depth : -60, z],
              [width, height, 60 - depth],
            ),
          ).toEqual([]);
          const hit = firstFace(parts);
          // The socket is recessed at the center. Measure the plate on each side.
          for (const offset of [-width / 3, width / 3]) {
            const face = hit([x + offset, 60 * sign, z], [0, -sign, 0]);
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
    [S.LEFT_HAND, RegExp('^la-' + hand)],
    [S.RIGHT_HAND, RegExp('^ra-' + hand)],
    [S.LEFT_THIGH, /^ll-/],
    [S.RIGHT_THIGH, /^rl-/],
    [S.LEFT_SHIN, RegExp('^ll-' + shin)],
    [S.RIGHT_SHIN, RegExp('^rl-' + shin)],
    [S.LEFT_FOOT, RegExp('^ll-' + foot)],
    [S.RIGHT_FOOT, RegExp('^rl-' + foot)],
  ],
});
