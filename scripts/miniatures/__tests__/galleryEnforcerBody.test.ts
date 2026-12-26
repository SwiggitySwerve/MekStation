/** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { describeBodyLosses } from './bodyLosses.test-support';

const forearm = '(elbow|frame-(core|elbow|slat|tray)|housing|sleeve|tray)';
const foot = '(foot|frame-(ankle|hub|instep)|heel|instep|spur|toes)';
/** The knee with its guard and everything under it. */
const shin = `(calf|frame-(calf|knee|shank)|knee|shin|${foot})`;

describeBodyLosses('enforcer', {
  chassisId: 'enforcer-original',
  waist: 60.5,
  panes: ['hd-glass-lamp', 'hd-glass-visor'],
  // Both arms end in a sleeve for a gun.
  missing: [S.LEFT_HAND, S.RIGHT_HAND],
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
