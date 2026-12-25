/** What the log says when a wounded pilot is hit together with their crew. */
import type { IPilotHitPayload } from '@/types/gameplay';

import { MECH_CREW_ROLES } from '@/types/pilot/MechCrewType';

import { formatPilotHitEntry, isPilotKilled } from '../../damageFeedback';
import { woundsAt } from '../replayLogFolds';

const { Pilot, Gunner } = MECH_CREW_ROLES;

const hit = (more: Partial<IPilotHitPayload>): IPilotHitPayload => ({
  unitId: 'tripod',
  wounds: 1,
  totalWounds: 1,
  source: 'fall',
  consciousnessCheckRequired: true,
  consciousnessCheckPassed: true,
  ...more,
});

it.each([
  [
    'the pilot dies alone',
    { pilotExtraHits: 5 },
    '6/6 killed',
    'Pilot killed · Triton (6 wounds, fall)',
    true,
  ],
  [
    'the pilot dies and the gunner passes out',
    {
      pilotExtraHits: 5,
      knockedOutRoles: [Gunner],
      consciousnessCheckPassed: false,
    },
    '6/6 killed gunner unconscious',
    'Pilot killed · Triton (6 wounds, fall) — gunner unconscious',
    true,
  ],
  [
    'the wounded pilot passes out',
    { pilotExtraHits: 3, knockedOutRoles: [Pilot] },
    '4/6 pilot unconscious',
    'Crew takes 1 hit (4/6 wounds, fall) — pilot unconscious',
    false,
  ],
  [
    'nobody brought hits in',
    {},
    '1/6',
    'Pilot takes 1 hit (1/6 wounds, fall)',
    false,
  ],
] as const)('%s', (_what, more, wounds, line, killed) => {
  const payload = hit(more);
  expect(woundsAt(payload)).toBe(wounds);
  expect(formatPilotHitEntry(payload, () => 'Triton')).toBe(line);
  expect(isPilotKilled(payload)).toBe(killed);
});
