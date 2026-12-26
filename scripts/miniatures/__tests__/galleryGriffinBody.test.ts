/** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { describeBodyLosses } from './bodyLosses.test-support';

/** The knee joint and everything under it. */
const shin =
  '(ankle|calf|frame-(ankle|collar|knee|rods|sole)|heel|knee|shin|toe)';
const foot = '(ankle$|frame-sole|heel|toe)';

describeBodyLosses('griffin', {
  chassisId: 'griffin-original',
  waist: 54,
  panes: [
    'hd-glass-lamp-l',
    'hd-glass-lamp-r',
    'hd-glass-side-l',
    'hd-glass-side-r',
    'hd-glass-slot',
    'hd-glass-window',
  ],
  losses: [
    [S.HEAD, /^hd-/],
    [S.LEFT_TORSO, /^l[ta]-/],
    [S.RIGHT_TORSO, /^r[ta]-/],
    [S.LEFT_UPPER_ARM, /^la-/],
    [S.RIGHT_UPPER_ARM, /^ra-/],
    [S.LEFT_FOREARM, /^la-(cuff|elbow|forearm|frame-(elbow|hand))/],
    [
      S.RIGHT_FOREARM,
      /^ra-(cuff|elbow|forearm|frame-(elbow|hand)|inner|panel|rail|saddle)/,
    ],
    [S.LEFT_HAND, /^la-frame-hand-/],
    // The wrist stays in the cuff.
    [S.RIGHT_HAND, /^ra-frame-hand-(core|fingers|palm|thumb)/],
    [S.LEFT_THIGH, /^ll-/],
    [S.RIGHT_THIGH, /^rl-/],
    [S.LEFT_SHIN, RegExp('^ll-' + shin)],
    [S.RIGHT_SHIN, RegExp('^rl-' + shin)],
    [S.LEFT_FOOT, RegExp('^ll-' + foot)],
    [S.RIGHT_FOOT, RegExp('^rl-' + foot)],
  ],
});
