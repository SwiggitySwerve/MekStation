/* @spec docs/miniature-weapon-mounts.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import {
  describeBodyLosses,
  legLosses,
  UPPER_LOSSES,
} from './bodyLosses.test-support';

const forearm =
  '(collar|cuff|forearm|frame-(catch|elbow|hand|tray)|sleeve|tray)';
const shin =
  '(ankle|calf|collar|deck|frame-(ankle|band|knee)|guard|heel|instep|knee|side|sole|toe)';
const foot = '(collar|deck|frame-ankle|guard|heel|instep|side|sole|toe)';

describeBodyLosses('hunchback', {
  chassisId: 'hunchback-original',
  waist: 56.13,
  solidFittings: true,
  solidCount: 439,
  panes: ['hd-glass-front', 'hd-glass-left', 'hd-glass-right'],
  losses: [
    ...UPPER_LOSSES,
    [S.LEFT_FOREARM, RegExp('^la-' + forearm)],
    [S.RIGHT_FOREARM, RegExp('^ra-' + forearm)],
    [S.LEFT_HAND, /^la-frame-hand-/],
    [S.RIGHT_HAND, /^ra-frame-hand-/],
    ...legLosses(shin, foot),
  ],
});
