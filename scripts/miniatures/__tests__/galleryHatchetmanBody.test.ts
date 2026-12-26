/** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { describeBodyLosses } from './bodyLosses.test-support';

const hand = '(hand|finger|palm|thumb|hatchet|frame-(grip|knuckle|palm|thumb))';
const forearm =
  '(elbow|frame-(elbow|forearm|laser)|cuff|forearm|laser|' + hand + ')';
const foot = '(ankle|frame-(ankle|toe|heel)|toe|side-toe|heel)';
const shin =
  '(jet|frame-(jet|knee)|knee|glass-lamp|lamp|calf|shield|shank|shin|' +
  foot +
  ')';

describeBodyLosses('hatchetman', {
  chassisId: 'hatchetman-original',
  waist: 62,
  panes: [
    'ct-glass-lamp',
    'hd-glass',
    'hd-glass-camera',
    'hd-glass-eye',
    'hd-glass-sensor',
    'll-glass-lamp',
    'rl-glass-lamp',
  ],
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
