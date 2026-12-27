/** @spec docs/miniature-weapon-mounts.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { firstFace } from './bodyDisplay.test-support';
import { describeBodyLosses } from './bodyLosses.test-support';
import { obstructingParts } from './bodySurface.test-support';

const hand = '(finger|frame-(finger|palm|thumb)|hand-guard|thumb)';
const forearm =
  '(bearing-(pin|race)|bracer|elbow|forearm|frame-(elbow|sling|socket|wrist)|ram|sling|vambrace|' +
  hand +
  ')';
const foot =
  '(ankle|bearing-clasp|catch|frame-(ankle|boot|toe)|heel|instep|spur|toe)';
const shin =
  '(bearing-flex|calf|frame-(chamber-lower|flex|knee|shank)|greave|jet-lower|knee|rim-nozzle-lower|shin|' +
  foot +
  ')';

describeBodyLosses('grasshopper', {
  chassisId: 'grasshopper-original',
  waist: 61.7,
  panes: ['hd-glass-eye'],
  solidFittings: true,
  display: {
    tonnage: 70,
    tests: (read) => {
      it('keeps the left eye exposed beside the head launcher', () => {
        const hit = firstFace(read().parts);
        for (const x of [-4, -3.5, -3, -2.5])
          for (const z of [89, 89.5])
            expect(hit([x, 60, z], [0, -1, 0])).toMatchObject({
              name: 'hd-glass-eye',
              front: true,
            });
      });

      // GHR-5H. The receiver above the right shoulder belongs to the head.
      it.each([
        ['hd-cradle', 10.86, -2.76, 94.86, 6.5, 5.48],
        ['ct-saddle', 0, 11.92, 67.35, 6.71, 5.56],
        ['lt-socket', -8.26, 8.76, 65.62, 6.21, 5.13],
        ['rt-socket', 8.26, 8.76, 65.62, 6.21, 5.13],
        ['la-sling', -25.17, 0.48, 60.13, 6.21, 5.13],
        ['ra-sling', 25.67, 3.02, 59.72, 6.21, 5.13],
      ] as const)(
        'keeps the stock seat and the entire firing path clear at %s',
        (name, x, y, z, width, height) => {
          const { parts } = read();
          expect(
            obstructingParts(parts, [x, y + 0.001, z], [width, height, 60 - y]),
          ).toEqual([]);
          const hit = firstFace(parts);
          for (const dx of [-0.3, 0, 0.3]) {
            const face = hit([x + dx * width, 60, z], [0, -1, 0]);
            expect(face).toMatchObject({ name, front: true });
            expect(face.distance).toBeCloseTo(60 - y, 3);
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
    [S.LEFT_THIGH, /^ll-(?!bearing-socket)/],
    [S.RIGHT_THIGH, /^rl-(?!bearing-socket)/],
    [S.LEFT_SHIN, RegExp('^ll-' + shin)],
    [S.RIGHT_SHIN, RegExp('^rl-' + shin)],
    [S.LEFT_FOOT, RegExp('^ll-' + foot)],
    [S.RIGHT_FOOT, RegExp('^rl-' + foot)],
  ],
});
