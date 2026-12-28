/** @spec docs/miniature-weapon-mounts.md */
import { Ray, Vector3 } from 'three';

import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';

import { TRIANGLE_TARGETS } from '../convert';
import { firstHit, meshTree } from '../mounts/checks';
import { converted } from './bodyConversion.test-support';
import { describeBody } from './bodyFiles.test-support';
import { describeBodyLosses, UPPER_LOSSES } from './bodyLosses.test-support';

const waist = 63.2;

describeBody('valkyrie', (loaded) => {
  it.each(Object.values(TRIANGLE_TARGETS))(
    'shows the windshield across both diagonals and all four side panes at target %i',
    async (target) => {
      const { surfaces } = await converted(loaded, waist, target);
      const glass = meshTree(surfaces.filter((s) => s.material === M.Eye));
      const armor = meshTree(surfaces.filter((s) => s.material !== M.Eye));
      // A pane can survive behind the mask with only a diagonal strip visible.
      const center = [0.75, 2, 3.5].flatMap((x) =>
        [91.75, 92.5, 93.5].map((z) => [x, z]),
      );
      const sides = [
        [6.5, 93.5],
        [-3.5, 93.5],
        [4.85, 91.5],
        [-1.25, 91.5],
      ];
      const hidden = [...center, ...sides].filter(([x, z]) => {
        const ray = new Ray(new Vector3(x, 60, z), new Vector3(0, -1, 0));
        const hit = new Vector3();
        return firstHit(glass, ray, hit) >= firstHit(armor, ray, hit);
      });
      expect(hidden).toEqual([]);
    },
  );
});

describeBodyLosses('valkyrie', {
  chassisId: 'valkyrie-original',
  waist,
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
