import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { describeBodyLosses, UPPER_LOSSES } from './bodyLosses.test-support';

describeBodyLosses('valkyrie', {
  chassisId: 'valkyrie-original',
  waist: 63.2,
  panes: ['hd-glass', 'hd-glass-1', 'hd-glass-2', 'hd-glass-3', 'hd-glass-4'],
  missing: [S.RIGHT_HAND],
  losses: [
    ...UPPER_LOSSES,
    [
      S.LEFT_FOREARM,
      /^la-(frame-elbow|cuff|elbow|frame-wrist|palm|hand|finger|thumb)/,
    ],
    [S.RIGHT_FOREARM, /^ra-(frame-elbow|cuff|nose|ridge|panel|intake|housing)/],
    [S.LEFT_HAND, /^la-(palm|hand|finger|thumb)/],
    [S.LEFT_SHIN, /^ll-(?!haunch|hip|flap|thigh|frame-hip)/],
    [S.RIGHT_SHIN, /^rl-(?!haunch|hip|thigh|frame-hip)/],
    [S.LEFT_THIGH, /^ll-/],
    [S.RIGHT_THIGH, /^rl-/],
    [
      S.LEFT_FOOT,
      /^ll-(frame-)?(foot|toe|heel(?!-strut)|vamp|instep|ankle|post)/,
    ],
    [
      S.RIGHT_FOOT,
      /^rl-(frame-)?(foot|toe|heel(?!-strut)|vamp|instep|ankle|post)/,
    ],
  ],
});
