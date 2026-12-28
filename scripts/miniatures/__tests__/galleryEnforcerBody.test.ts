import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import {
  describeBodyLosses,
  legLosses,
  UPPER_LOSSES,
} from './bodyLosses.test-support';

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
    ...UPPER_LOSSES,
    [S.LEFT_FOREARM, RegExp('^la-' + forearm)],
    [S.RIGHT_FOREARM, RegExp('^ra-' + forearm)],
    ...legLosses(shin, foot),
  ],
});
