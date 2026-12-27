/** @spec docs/miniature-weapon-mounts.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { firstFace } from './bodyDisplay.test-support';
import { describeBodyLosses } from './bodyLosses.test-support';
import { obstructingParts } from './bodySurface.test-support';

const hand = '(frame-(grip|wrist)|finger|hand-plate|palm|thumb)';
const forearm = '(frame-(elbow|hinge)|elbow-bearing|armour|backplate|socket)';
const foot = '(ankle|cuff|foot|frame-(ankle|sole)|heel-guard|instep)';
const shin =
  '(calf|frame-(knee|shank|strut|latch)|greave|heel-tendon|knee|shin|strut|yoke|' +
  foot +
  ')';

describeBodyLosses('dragon', {
  chassisId: 'dragon-original',
  waist: 58,
  panes: ['hd-glass-front', 'hd-glass-side-l', 'hd-glass-side-r'],
  solidFittings: true,
  missing: [S.RIGHT_HAND],
  display: {
    tonnage: 60,
    tests: (read) => {
      it('shows all three panes between the brow and the sill', () => {
        const hit = firstFace(read().parts);
        for (const [x, name] of [
          [-5.6, 'hd-glass-side-l'],
          [0, 'hd-glass-front'],
          [5.6, 'hd-glass-side-r'],
        ] as const) {
          for (const z of [85, 86])
            expect(hit([x, 60, z], [0, -1, 0])).toMatchObject({
              name,
              front: true,
            });
        }
      });

      // Wall center, stock cross section, clear opening and section to lose.
      // The right sleeve has no hand, so that loss must leave it untouched.
      it.each([
        ['ct-prow', [0, 25.45, 68.6], [9.19, 7.75], [9.92, 8.58], S.LEFT_TORSO],
        [
          'la-cradle',
          [-37.1215, 7.8598, 50.6999],
          [6.58, 5.44],
          [7.24, 6.12],
          S.LEFT_HAND,
        ],
        [
          'ra-sleeve',
          [38.418, 6.2811, 62.509],
          [6.94, 6.1],
          [7.62, 6.88],
          S.RIGHT_HAND,
        ],
        [
          'lt-pack',
          [-9.5, -11, 79.2],
          [6.58, 5.44],
          [6.98, 5.84],
          S.LEFT_UPPER_ARM,
        ],
      ] as const)(
        'keeps the full firing path to %s open',
        (
          name,
          [x, y, z],
          [width, height],
          [openingWidth, openingHeight],
          section,
        ) => {
          const side = Math.sign(y);
          for (const parts of [read().parts, read().afterLoss(section)]) {
            const hit = firstFace(parts);
            for (const dx of [-width / 2, 0, width / 2]) {
              for (const dz of [-height / 2, 0, height / 2]) {
                const face = hit([x + dx, 60 * side, z + dz], [0, -side, 0]);
                expect(face).toMatchObject({ name, front: true });
                expect(face.distance).toBeCloseTo(60 - Math.abs(y), 3);
              }
            }
            // Stay 0.001 inside each wall to allow for float32 scaling.
            const depth = Math.abs(y) + 0.001;
            expect(
              obstructingParts(
                parts,
                [x, side > 0 ? depth : -60, z],
                [openingWidth - 0.002, openingHeight - 0.002, 60 - depth],
              ),
            ).toEqual([]);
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
    [
      S.LEFT_FOREARM,
      RegExp('^la-(' + forearm + '|vambrace|cradle|wrist-collar|' + hand + ')'),
    ],
    [S.RIGHT_FOREARM, RegExp('^ra-(' + forearm + '|sleeve|ventral|cap)')],
    [S.LEFT_HAND, RegExp('^la-' + hand)],
    [S.LEFT_THIGH, /^ll-/],
    [S.RIGHT_THIGH, /^rl-/],
    [S.LEFT_SHIN, RegExp('^ll-' + shin)],
    [S.RIGHT_SHIN, RegExp('^rl-' + shin)],
    [S.LEFT_FOOT, RegExp('^ll-' + foot)],
    [S.RIGHT_FOOT, RegExp('^rl-' + foot)],
  ],
});
