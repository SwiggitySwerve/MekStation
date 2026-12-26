/** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { describeBodyLosses } from './bodyLosses.test-support';

const hand = '(frame-hand|hand)-';
/** The elbow, the launcher round the fist, and the fist. */
const forearm = `(belly|elbow|frame-(belly|elbow|fork|housing|keel|palm|ring|slot)|housing|keel|rail|sleeve|${hand})`;
const foot = '(ankle|frame-(ankle|link|sole)|heel|instep|toe)';
/** The knee with its guard and everything under it. */
const shin = `(brace|calf|frame-(calf|channel|knee|notch|pivot|shin|vent)|knee|shin|${foot})`;

describeBodyLosses('crusader', {
  chassisId: 'crusader-original',
  waist: 62,
  panes: ['hd-glass-visor'],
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
