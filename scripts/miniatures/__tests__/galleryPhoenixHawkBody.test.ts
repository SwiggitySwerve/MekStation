import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import {
  describeBodyLosses,
  legLosses,
  UPPER_LOSSES,
} from './bodyLosses.test-support';

/** The knee joint and everything under it. */
const shin =
  '(ankle|calf|cuff|frame-(ankle|calf|knee)|heel|instep|knee|pod|shin|side|sole|toe)';
const foot = '(ankle|frame-ankle|heel|instep|sole|toe)';
/** The wrist stays on the forearm when the hand is lost. */
const hand = '(frame-hand-(back|finger|palm|thumb))';
const forearm = 'elbow|fore|frame-(collar|elbow|hand)|receiver|wrist';

describeBodyLosses('phoenixhawk', {
  chassisId: 'phoenix-hawk-original',
  waist: 62,
  panes: ['hd-glass-canopy'],
  losses: [
    ...UPPER_LOSSES,
    [S.LEFT_FOREARM, RegExp(`^la-(${forearm})`)],
    [S.RIGHT_FOREARM, RegExp(`^ra-(${forearm})`)],
    [S.LEFT_HAND, RegExp('^la-' + hand)],
    [S.RIGHT_HAND, RegExp('^ra-' + hand)],
    ...legLosses(shin, foot),
  ],
});
