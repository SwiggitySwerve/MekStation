import {
  legPilotingModifiers,
  lostLegModifier,
} from '@/utils/gameplay/pilotingSkillRolls/legModifiers';

const QUAD = { isQuad: true };
const TRIPOD = { isTripod: true };

// The legs as they stood before the phase, plus five for each one lost in it
// (MegaMek 48fcb2f64 TWRulesPSR.java:181, QuadMek.java:323-372).
it.each([
  ['a biped, its first leg', {}, ['left_leg'], 1, 5],
  ['a biped, both at once', {}, ['left_leg', 'right_leg'], 2, 10],
  ['a quad, its first leg', QUAD, ['left_arm'], 1, -2 + 5],
  ['a quad, its second later', QUAD, ['left_arm', 'left_leg'], 1, 5],
  ['a quad, two at once', QUAD, ['left_arm', 'left_leg'], 2, -2 + 10],
  [
    'a quad, its third later',
    QUAD,
    ['left_arm', 'right_arm', 'left_leg'],
    1,
    5 + 5,
  ],
  ['a tripod, its first leg', TRIPOD, ['center_leg'], 1, -1 + 5],
])('%s: the pilot avoids a wound at %#', (_, chassis, lost, now, total) => {
  const legs = legPilotingModifiers({
    destroyedLocations: lost,
    isQuadMek: 'isQuad' in chassis,
    isTripodMek: 'isTripod' in chassis,
  }).reduce((sum, { value }) => sum + value, 0);
  expect(
    legs + lostLegModifier({ ...chassis, destroyedLocations: lost }, now),
  ).toBe(total);
});
