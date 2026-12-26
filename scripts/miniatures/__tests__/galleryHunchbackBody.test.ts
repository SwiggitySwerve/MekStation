/** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { describeBodyLosses } from './bodyLosses.test-support';

/** The elbow and everything in front of it. */
const forearm = (arm: string) =>
  RegExp(
    `^${arm}-(collar|cuff|forearm|frame-(catch|elbow|hand|tray)|sleeve|tray)`,
  );
/** The knee joint and everything under it. */
const shin = (leg: string) =>
  RegExp(
    `^${leg}-(ankle|calf|collar|deck|frame-(ankle|band|knee)|guard|heel|instep|knee|side|sole|toe)`,
  );
const foot = (leg: string) =>
  RegExp(`^${leg}-(collar|deck|frame-ankle|guard|heel|instep|side|sole|toe)`);

describeBodyLosses('hunchback', {
  chassisId: 'hunchback-original',
  waist: 56.13,
  panes: ['hd-glass-front', 'hd-glass-left', 'hd-glass-right'],
  // Fins inside three vents.
  dropped: [
    ...[0, 1, 2, 3].map((i) => 'ct-foot-fin-' + i),
    ...[0, 1, 2, 3].map((i) => 'ct-vent-fin-' + i),
    ...[0, 1, 2, 3].map((i) => 'rt-grille-' + i),
  ],
  losses: [
    [S.HEAD, /^hd-/],
    [S.LEFT_TORSO, /^l[ta]-/],
    [S.RIGHT_TORSO, /^r[ta]-/],
    [S.LEFT_UPPER_ARM, /^la-/],
    [S.RIGHT_UPPER_ARM, /^ra-/],
    [S.LEFT_FOREARM, forearm('la')],
    [S.RIGHT_FOREARM, forearm('ra')],
    [S.LEFT_HAND, /^la-frame-hand-/],
    [S.RIGHT_HAND, /^ra-frame-hand-/],
    [S.LEFT_THIGH, /^ll-/],
    [S.RIGHT_THIGH, /^rl-/],
    [S.LEFT_SHIN, shin('ll')],
    [S.RIGHT_SHIN, shin('rl')],
    [S.LEFT_FOOT, foot('ll')],
    [S.RIGHT_FOOT, foot('rl')],
  ],
});
