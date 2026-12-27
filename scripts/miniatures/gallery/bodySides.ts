/**
 * Which side of centre a shell lies on, and the sections each side carries.
 */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import type { IStripMesh } from './stripMesh';

type Shell = Pick<IStripMesh['shells'][number], 'lo' | 'hi'>;

/** -1 or 1 for a shell lying wholly left or right of centre, touching it
 * nowhere. 0 for one that reaches or crosses it, as the pelvis does. */
export const sideOf = (shell: Shell): -1 | 0 | 1 =>
  shell.hi[0] < 0 ? -1 : shell.lo[0] > 0 ? 1 : 0;

export const BODY_SIDES = [
  {
    name: 'left',
    sign: -1,
    arm: S.LEFT_UPPER_ARM,
    forearm: S.LEFT_FOREARM,
    hand: S.LEFT_HAND,
    torso: S.LEFT_TORSO,
    thigh: S.LEFT_THIGH,
  },
  {
    name: 'right',
    sign: 1,
    arm: S.RIGHT_UPPER_ARM,
    forearm: S.RIGHT_FOREARM,
    hand: S.RIGHT_HAND,
    torso: S.RIGHT_TORSO,
    thigh: S.RIGHT_THIGH,
  },
] as const;
