/** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { describeBodyLosses } from './bodyLosses.test-support';

const foot = '(frame-(ankle|link)|foot|bearing-(inner|outer|heel)|sleeve|rim)';
const shin =
  '(bearing-knee|reach|hock|kneecap|frame-(hinge|gills|throat)|heelplate|shin|shank|outer|inner|rearstrip|' +
  foot +
  ')';

describeBodyLosses('cicada', {
  chassisId: 'cicada-original',
  waist: 67,
  solidFittings: true,
  panes: [
    'hd-glass-center',
    'hd-glass-left',
    'hd-glass-quarter-left',
    'hd-glass-quarter-right',
    'hd-glass-right',
  ],
  missing: [S.LEFT_FOREARM, S.RIGHT_FOREARM, S.LEFT_HAND, S.RIGHT_HAND],
  losses: [
    [S.HEAD, /^hd-/],
    [S.LEFT_TORSO, /^l[ta]-/],
    [S.RIGHT_TORSO, /^r[ta]-/],
    [S.LEFT_UPPER_ARM, /^la-/],
    [S.RIGHT_UPPER_ARM, /^ra-/],
    [S.LEFT_THIGH, /^ll-/],
    [S.RIGHT_THIGH, /^rl-/],
    [S.LEFT_SHIN, RegExp('^ll-' + shin)],
    [S.RIGHT_SHIN, RegExp('^rl-' + shin)],
    [S.LEFT_FOOT, RegExp('^ll-' + foot)],
    [S.RIGHT_FOOT, RegExp('^rl-' + foot)],
  ],
});
