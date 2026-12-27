import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import {
  describeBodyLosses,
  legLosses,
  UPPER_LOSSES,
} from './bodyLosses.test-support';

const hand = '(palm|frame-hand|finger|thumb)';
const leftForearm =
  '(frame-(elbow|forearm|cuff)|elbow|bearing-(elbow|handle)|cuff|forearm|' +
  hand +
  ')';
const rightForearm =
  /^ra-(frame-(elbow|top-box|mouth|lower)|elbow|bearing-elbow|top-box|housing|sleeve|collar|lug|lower|keel)/;
const foot =
  '(band|frame-(band|slot|heel|toe|channel|instep)|heel|bearing-heel|lug|instep|toe)';
const shin =
  '(ankle|disc|knee|frame-(knee|cap|calf|shin|rods)|calf|shin|bearing-rod|fin|rod-collar|' +
  foot +
  ')';

describeBodyLosses('centurion', {
  chassisId: 'centurion-original',
  waist: 61,
  solidFittings: true,
  panes: ['hd-glass-visor'],
  missing: [S.RIGHT_HAND],
  losses: [
    ...UPPER_LOSSES,
    [S.LEFT_FOREARM, RegExp('^la-' + leftForearm)],
    [S.RIGHT_FOREARM, rightForearm],
    [S.LEFT_HAND, RegExp('^la-' + hand)],
    ...legLosses(shin, foot),
  ],
});
