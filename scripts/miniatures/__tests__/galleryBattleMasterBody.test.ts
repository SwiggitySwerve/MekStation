/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { describeBodyLosses } from './bodyLosses.test-support';

const fingers = '(palm|thumb|finger|hand-plate|frame-wrist|wrist-bearing)';
const grip =
  '(breech|frame-(grip|magazine|socket|trigger)|grip-heel|holder|magazine|receiver)';
const rightHand = '(' + fingers + '|' + grip + ')';
const sleeve = '(cuff|forearm|frame-(bay|forearm)|outer|vambrace)';
const boot = '(ankle-|cuff|foot|frame-(ankle|notch)|heel|instep|toe-)';
const shin =
  '(calf-|frame-(calf|knee-badge|shank)|hinge-|hub-|knee|shank|shin|' +
  boot +
  ')';

describeBodyLosses('battlemaster', {
  chassisId: 'battlemaster-original',
  waist: 55.15,
  panes: ['hd-glass'],
  solidFittings: true,
  losses: [
    [S.HEAD, /^hd-/],
    [S.LEFT_TORSO, /^l[ta]-/],
    [S.RIGHT_TORSO, /^r[ta]-/],
    [S.LEFT_UPPER_ARM, /^la-/],
    [S.RIGHT_UPPER_ARM, /^ra-/],
    [S.LEFT_FOREARM, RegExp('^la-(' + sleeve + '|' + fingers + ')')],
    [S.RIGHT_FOREARM, RegExp('^ra-(' + sleeve + '|' + rightHand + ')')],
    [S.LEFT_HAND, RegExp('^la-' + fingers)],
    [S.RIGHT_HAND, RegExp('^ra-' + rightHand)],
    [S.LEFT_THIGH, /^ll-/],
    [S.RIGHT_THIGH, /^rl-/],
    [S.LEFT_SHIN, RegExp('^ll-' + shin)],
    [S.RIGHT_SHIN, RegExp('^rl-' + shin)],
    [S.LEFT_FOOT, RegExp('^ll-' + boot)],
    [S.RIGHT_FOOT, RegExp('^rl-' + boot)],
  ],
});
