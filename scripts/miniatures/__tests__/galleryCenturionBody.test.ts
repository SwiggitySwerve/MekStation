/** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { describeBodyLosses } from './bodyLosses.test-support';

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
    [S.HEAD, /^hd-/],
    [S.LEFT_TORSO, /^l[ta]-/],
    [S.RIGHT_TORSO, /^r[ta]-/],
    [S.LEFT_UPPER_ARM, /^la-/],
    [S.RIGHT_UPPER_ARM, /^ra-/],
    [S.LEFT_FOREARM, RegExp('^la-' + leftForearm)],
    [S.RIGHT_FOREARM, rightForearm],
    [S.LEFT_HAND, RegExp('^la-' + hand)],
    [S.LEFT_THIGH, /^ll-/],
    [S.RIGHT_THIGH, /^rl-/],
    [S.LEFT_SHIN, RegExp('^ll-' + shin)],
    [S.RIGHT_SHIN, RegExp('^rl-' + shin)],
    [S.LEFT_FOOT, RegExp('^ll-' + foot)],
    [S.RIGHT_FOOT, RegExp('^rl-' + foot)],
  ],
});
