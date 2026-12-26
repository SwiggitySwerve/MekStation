/** @spec docs/miniature-weapon-mounts.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { firstFace } from './bodyDisplay.test-support';
import { describeBodyLosses } from './bodyLosses.test-support';

const hand = '(hand-|frame-hand-)';
const forearm =
  '(channel-rib|cuff|elbow|frame-(border|channel|elbow)|gauntlet|guard|socket-rim|' +
  hand +
  ')';
const foot = '(ankle-bearing|frame-ankle|shoe|toe-)';
const shin = '(calf|greave|knee|' + foot + ')';

describeBodyLosses('banshee', {
  chassisId: 'banshee-original',
  waist: 65,
  panes: ['hd-glass'],
  solidFittings: true,
  display: {
    tonnage: 95,
    tests: (read) => {
      it.each([
        [S.LEFT_TORSO, 'ct-breast', [-60, 3.862016, 69.409353], [1, 0, 0]],
        [S.RIGHT_FOOT, 'rl-calf', [11.522513, -60, 10.950935], [0, 1, 0]],
      ] as const)(
        'shows the outside of surviving armor after losing the %s',
        (section, name, origin, dir) => {
          const { parts, afterLoss } = read();
          const before = firstFace(parts)(origin, dir);
          expect(before.name).not.toBe(name);
          expect(before.front).toBe(true);
          const exposed = firstFace(afterLoss(section))(origin, dir);
          expect(exposed.name).toBe(name);
          expect(exposed.front).toBe(true);
        },
      );
      it('leaves both cheek inlets and the visor open', () => {
        const first = firstFace(read().parts);
        for (const side of [-1, 1]) {
          expect(first([side * 2.2, 50, 89], [0, -1, 0]).name).toBe(
            'hd-frame-cheek-' + (side < 0 ? 'l' : 'r'),
          );
          expect(first([side * 3.1, 50, 93.52], [0, -1, 0]).name).toBe(
            'hd-glass',
          );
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
