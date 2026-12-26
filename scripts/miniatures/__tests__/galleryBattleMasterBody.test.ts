/** @spec docs/miniature-weapon-mounts.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { firstFace } from './bodyDisplay.test-support';
import { describeBodyLosses } from './bodyLosses.test-support';

const fingers = '(palm|thumb|finger|hand-plate|frame-wrist|wrist-bearing)';
const grip =
  '(breech|frame-(grip|magazine|socket|trigger)|grip-heel|holder|magazine|receiver)';
const rightHand = '(' + fingers + '|' + grip + ')';
const sleeve = '(cuff|forearm|frame-(bay|forearm)|outer|vambrace)';
const boot = '(ankle-|cuff|foot|frame-(ankle|notch)|heel|instep|toe-)';
const shin =
  '(calf-|frame-(calf|knee-badge|shank)|hinge-|hub-|knee|shank|shin|' +
  boot +
  ')';

describeBodyLosses('battlemaster', {
  chassisId: 'battlemaster-original',
  waist: 55.15,
  panes: ['hd-glass'],
  solidFittings: true,
  display: {
    tonnage: 85,
    tests: (read) => {
      it('keeps the left outer seat open to the edge of its bore', () => {
        const hit = firstFace(read().parts)(
          [-18.665506, 60, 77.127112],
          [0, -1, 0],
        );
        expect(hit.front).toBe(true);
        expect(hit.name).toBe('lt-frame-port-1');
      });
      it.each([
        ['lt-frame-port-0', -9.68, 75.96, 1.5, 1],
        ['rt-frame-port-0', 9.68, 75.96, 1.5, 1],
        ['lt-frame-port-1', -16.49, 77.43, 1.5, 1],
        ['rt-frame-port-1', 16.49, 77.43, 1.5, 1],
        // The simplified pack plates cover the edges of both rear seats.
        ['lt-frame-rear', -8.05, 69.66, 1.1, -1],
        ['rt-frame-rear', 8.05, 69.66, 1.1, -1],
        ['ra-frame-socket', 28.373, 66.992, 2.3, 1],
      ] as const)(
        'shows the %s gun seat around its center',
        (seat, x, z, radius, side) => {
          const hit = firstFace(read().parts);
          const hidden = Array.from({ length: 16 }, (_, i) => {
            const turn = (i * Math.PI) / 8;
            return hit(
              [
                x + radius * Math.cos(turn),
                side * 60,
                z + radius * Math.sin(turn),
              ],
              [0, -side, 0],
            );
          }).filter((face) => face.name !== seat || !face.front);
          expect(hidden).toEqual([]);
        },
      );
      it('keeps the glass and scope clear of the cowl and crown', () => {
        const hit = firstFace(read().parts);
        const face = (x: number, z: number) => hit([x, 60, z], [0, -1, 0]);
        const points = [-3.1, 3.1].flatMap((x) =>
          [74, 81, 85.6].map((z) => face(x, z).name),
        );
        expect(points).toEqual(Array(6).fill('hd-glass'));
        expect(face(0.08, 89.5).name).toBe('hd-frame-scope');
      });
      it('keeps both canopy bands in front of the glass', () => {
        const hit = firstFace(read().parts);
        // Follow both arcs out to the corners. At the narrow upper band
        // sample above and below its center line to catch a thinning strip.
        for (const [x, upper, lower] of [
          [0.08, 85.45, 77.1],
          [1.2, 85.35, 77.03],
          [2.4, 85.07, 76.75],
          [3.6, 84.55, 76.15],
          [4.8, 83.57, 74.98],
        ]) {
          for (const side of [-1, 1]) {
            for (const z of [upper - 0.12, upper, upper + 0.12]) {
              const face = hit([side * x, 60, z], [0, -1, 0]);
              expect(face.name).toBe('hd-band-1-rim');
              expect(face.front).toBe(true);
            }
            expect(hit([side * x, 60, lower], [0, -1, 0]).name).toBe(
              'hd-band-2-rim',
            );
          }
        }
      });
    },
  },
  losses: [
    [S.HEAD, /^hd-/],
    [S.LEFT_TORSO, /^l[ta]-/],
    [S.RIGHT_TORSO, /^r[ta]-/],
    [S.LEFT_UPPER_ARM, /^la-/],
    [S.RIGHT_UPPER_ARM, /^ra-/],
    [S.LEFT_FOREARM, RegExp('^la-(' + sleeve + '|' + fingers + ')')],
    [S.RIGHT_FOREARM, RegExp('^ra-(' + sleeve + '|' + rightHand + ')')],
    [S.LEFT_HAND, RegExp('^la-' + fingers)],
    [S.RIGHT_HAND, RegExp('^ra-' + rightHand)],
    [S.LEFT_THIGH, /^ll-/],
    [S.RIGHT_THIGH, /^rl-/],
    [S.LEFT_SHIN, RegExp('^ll-' + shin)],
    [S.RIGHT_SHIN, RegExp('^rl-' + shin)],
    [S.LEFT_FOOT, RegExp('^ll-' + boot)],
    [S.RIGHT_FOOT, RegExp('^rl-' + boot)],
  ],
});
