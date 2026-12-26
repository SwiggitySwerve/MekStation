/** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { describeBodyLosses } from './bodyLosses.test-support';

const hand = '(frame-palm|thumb|finger)';
/** The elbow bearings belong to the forearm. The struts above them stay put. */
const forearm = `(bearing-(inner|outer)|elbow|frame-(inset|socket)|housing|rail|${hand})`;
const foot = '(ankle|frame-arch|heel|instep|toe|foot)';
const shin = `(bearing|frame-vent|greave|guard|knee|shin|${foot})`;

describeBodyLosses('crusader', {
  chassisId: 'crusader-original',
  waist: 62,
  panes: ['hd-glass'],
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
