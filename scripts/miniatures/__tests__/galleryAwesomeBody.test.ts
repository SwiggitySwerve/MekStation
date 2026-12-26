/** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { describeBodyLosses } from './bodyLosses.test-support';

const hand = '(digit-pad|finger|frame-palm|hinge|knuckle-guard|palm-cap|thumb)';
const forearm =
  '(bracer|cowl|elbow|forearm|frame-(elbow|mount|return|wrist)|heel-bearing|mount-rim|pivot|sleeve|vambrace|wrist-band|' +
  hand +
  ')';
const foot =
  '(ankle-bearing|anklet|bridge|collar|frame-hinge|heel|outer-lug|rear-collar|saddle|source-sole|stirrup|toe)';
const shin =
  '(achilles|bearing-step|cheek|counterweight|frame-(knuckle|rear-return)|joint-frame-pad|knee-link|kneecap|pastern|pod|rear-crown|rear-pad|rear-step|shield-lip|source-calf|tibia|upright|' +
  foot +
  ')';

describeBodyLosses('awesome', {
  chassisId: 'awesome-original',
  waist: 54.95,
  solidFittings: true,
  panes: ['hd-glass', 'hd-sight-glass'],
  missing: [S.RIGHT_HAND],
  losses: [
    [S.HEAD, /^hd-/],
    [S.LEFT_TORSO, /^l[ta]-/],
    [S.RIGHT_TORSO, /^r[ta]-/],
    [S.LEFT_UPPER_ARM, /^la-/],
    [S.RIGHT_UPPER_ARM, /^ra-/],
    [S.LEFT_FOREARM, RegExp('^la-' + forearm)],
    [S.RIGHT_FOREARM, RegExp('^ra-' + forearm)],
    [S.LEFT_HAND, RegExp('^la-' + hand)],
    [S.LEFT_THIGH, /^ll-/],
    [S.RIGHT_THIGH, /^rl-/],
    [S.LEFT_SHIN, RegExp('^ll-' + shin)],
    [S.RIGHT_SHIN, RegExp('^rl-' + shin)],
    [S.LEFT_FOOT, RegExp('^ll-' + foot)],
    [S.RIGHT_FOOT, RegExp('^rl-' + foot)],
  ],
});
