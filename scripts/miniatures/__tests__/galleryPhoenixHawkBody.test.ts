/** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { describeBodyLosses } from './bodyLosses.test-support';

/** The knee joint and everything under it. */
const shin = (leg: string) =>
  RegExp(
    `^${leg}-(ankle|calf|cuff|frame-(ankle|calf|knee)|heel|instep|knee|pod|shin|side|sole|toe)`,
  );
const foot = (leg: string) =>
  RegExp(`^${leg}-(ankle|frame-ankle|heel|instep|sole|toe)`);
/** The wrist stays on the forearm when the hand is lost. */
const hand = '(frame-hand-(back|finger|palm|thumb))';
const forearm = 'elbow|fore|frame-(collar|elbow|hand)|receiver|wrist';

describeBodyLosses('phoenixhawk', {
  chassisId: 'phoenix-hawk-original',
  waist: 62,
  panes: ['hd-glass-canopy'],
  // The smallest links on the hip sockets.
  dropped: ['ct-link-0-l', 'ct-link-0-r', 'ct-link-2-l', 'ct-link-2-r'],
  losses: [
    [S.HEAD, /^hd-/],
    [S.LEFT_TORSO, /^l[ta]-/],
    [S.RIGHT_TORSO, /^r[ta]-/],
    [S.LEFT_UPPER_ARM, /^la-/],
    [S.RIGHT_UPPER_ARM, /^ra-/],
    [S.LEFT_FOREARM, RegExp(`^la-(${forearm})`)],
    [S.RIGHT_FOREARM, RegExp(`^ra-(${forearm})`)],
    [S.LEFT_HAND, RegExp('^la-' + hand)],
    [S.RIGHT_HAND, RegExp('^ra-' + hand)],
    [S.LEFT_THIGH, /^ll-/],
    [S.RIGHT_THIGH, /^rl-/],
    [S.LEFT_SHIN, shin('ll')],
    [S.RIGHT_SHIN, shin('rl')],
    [S.LEFT_FOOT, foot('ll')],
    [S.RIGHT_FOOT, foot('rl')],
  ],
});
