import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import {
  describeBodyLosses,
  legLosses,
  UPPER_LOSSES,
} from './bodyLosses.test-support';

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
    ...UPPER_LOSSES,
    [S.LEFT_FOREARM, RegExp('^la-' + forearm)],
    [S.RIGHT_FOREARM, RegExp('^ra-' + forearm)],
    [S.LEFT_HAND, RegExp('^la-' + hand)],
    [S.RIGHT_HAND, RegExp('^ra-' + hand)],
    ...legLosses(shin, foot),
  ],
});
