import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import {
  describeBodyLosses,
  legLosses,
  UPPER_LOSSES,
} from './bodyLosses.test-support';

const foot = '(frame-(ankle|link)|foot|bearing-(inner|outer|heel)|sleeve|rim)';
const shin =
  '(bearing-knee|reach|hock|kneecap|frame-(hinge|gills|throat)|heelplate|shin|shank|outer|inner|rearstrip|' +
  foot +
  ')';

describeBodyLosses('cicada', {
  chassisId: 'cicada-original',
  waist: 67,
  solidFittings: true,
  panes: [
    'hd-glass-center',
    'hd-glass-left',
    'hd-glass-quarter-left',
    'hd-glass-quarter-right',
    'hd-glass-right',
  ],
  missing: [S.LEFT_FOREARM, S.RIGHT_FOREARM, S.LEFT_HAND, S.RIGHT_HAND],
  losses: [...UPPER_LOSSES, ...legLosses(shin, foot)],
});
