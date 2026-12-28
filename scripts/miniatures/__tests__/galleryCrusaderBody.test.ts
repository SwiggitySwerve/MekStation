import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import {
  describeBodyLosses,
  legLosses,
  UPPER_LOSSES,
} from './bodyLosses.test-support';

const hand = '(frame-palm|thumb|finger)';
/** The elbow bearings belong to the forearm. The struts above them stay put. */
const forearm = `(bearing-(inner|outer)|elbow|frame-(inset|socket)|housing|rail|${hand})`;
const foot = '(ankle|frame-arch|heel|instep|toe|foot)';
const shin = `(bearing|frame-vent|greave|guard|knee|shin|${foot})`;

describeBodyLosses('crusader', {
  chassisId: 'crusader-original',
  waist: 62,
  panes: ['hd-glass'],
  losses: [
    ...UPPER_LOSSES,
    [S.LEFT_FOREARM, RegExp('^la-' + forearm)],
    [S.RIGHT_FOREARM, RegExp('^ra-' + forearm)],
    [S.LEFT_HAND, RegExp('^la-' + hand)],
    [S.RIGHT_HAND, RegExp('^ra-' + hand)],
    ...legLosses(shin, foot),
  ],
});
