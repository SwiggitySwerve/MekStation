import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import {
  describeBodyLosses,
  legLosses,
  UPPER_LOSSES,
} from './bodyLosses.test-support';

const foot = '(ankle|foot|frame-(ankle|notch|piston)|heel|toe|tongue)';
/** The knee with its guard and everything under it. */
const shin = `(calf|cuff|frame-(calf|knee|shank|shield)|knee|shank|shin|${foot})`;

describeBodyLosses('vindicator', {
  chassisId: 'vindicator-original',
  waist: 57.98,
  panes: ['hd-glass-pod', 'hd-glass-visor'],
  // The right arm ends in a housing.
  missing: [S.RIGHT_HAND],
  losses: [
    ...UPPER_LOSSES,
    [
      S.LEFT_FOREARM,
      /^la-(case|cuff|elbow|finger|forearm|frame-wrist|hand|mount|thumb)/,
    ],
    [
      S.RIGHT_FOREARM,
      /^ra-(bolt|clamp|collar|elbow|frame-housing|housing|lug|rail|weight)/,
    ],
    [S.LEFT_HAND, /^la-(finger|hand|mount|thumb)/],
    ...legLosses(shin, foot),
  ],
});
