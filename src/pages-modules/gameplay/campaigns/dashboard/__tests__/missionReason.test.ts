import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { buildMissionReadinessProjection } from '@/lib/campaign/readiness/missionReadinessProjection';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';

import { missionReason } from '../missionReason';

const pilot = {
  pilotId: 'ann',
  pilotName: 'Ann',
  status: CampaignPilotStatus.Active,
} as ICampaignRosterEntry;

/** What the dashboard says for these units under the real readiness rules. */
function reasonFor(...units: Partial<IRosterUnitProjection>[]) {
  const projection = buildMissionReadinessProjection({
    campaignId: 'patrol',
    mission: undefined,
    pilots: [pilot],
    units: units.map((unit, i) => ({
      unitId: `unit-${i}`,
      unitRef: 'atlas-as7-d',
      unitName: 'Atlas',
      chassisVariant: 'AS7-D',
      readiness: 'Ready' as const,
      ...unit,
    })),
  });
  return [projection.canLaunch, missionReason(projection)];
}

const ready = { pilotId: 'ann' };
const wreck = { unitName: 'Locust', readiness: 'Destroyed' as const };

it.each([
  ['no unit', [], false, 'A mission needs a unit.'],
  ['a unit without a pilot', [{}], false, 'Assign a pilot to Atlas.'],
  [
    'a wreck, which a pilot does not help, before a whole unit',
    [wreck, {}],
    false,
    'Assign a pilot to Atlas.',
  ],
  [
    'only a wreck',
    [{ ...wreck, ...ready }],
    false,
    'No unit can deploy. The roster says why.',
  ],
  ['one ready unit', [ready, {}], true, '1 unit will deploy.'],
  [
    'more ready units than a lance',
    [ready, ready, ready, ready, ready],
    true,
    '4 units will deploy.',
  ],
])('with %s says what comes next', (_what, units, canLaunch, words) => {
  expect(reasonFor(...units)).toEqual([canLaunch, words]);
});

it('says to hire while the roster has nobody to assign', () => {
  const projection = buildMissionReadinessProjection({
    campaignId: 'patrol',
    mission: undefined,
    pilots: [],
    units: [
      {
        unitId: 'unit-0',
        unitRef: 'atlas-as7-d',
        unitName: 'Atlas',
        chassisVariant: 'AS7-D',
        readiness: 'Ready',
      },
    ],
  });
  expect(missionReason(projection, () => false)).toBe(
    'Hire a pilot for Atlas.',
  );
  expect(missionReason(projection, () => true)).toBe(
    'Assign a pilot to Atlas.',
  );
});

it('names a unit the roster can crew before one that needs a hire', () => {
  const projection = buildMissionReadinessProjection({
    campaignId: 'patrol',
    mission: undefined,
    units: ['Manticore', 'Atlas'].map((unitName) => ({
      unitId: unitName,
      unitRef: 'atlas-as7-d',
      unitName,
      chassisVariant: 'AS7-D',
      readiness: 'Ready' as const,
    })),
  });
  expect(missionReason(projection, ({ unitId }) => unitId === 'Atlas')).toBe(
    'Assign a pilot to Atlas.',
  );
  expect(missionReason(projection, () => false)).toBe(
    'Hire a pilot for Manticore.',
  );
});

it('passes on any other blocker as the rules word it', () => {
  const message = 'A battle takes at most 12 of your units. Take 1 off.';
  expect(
    missionReason({
      canLaunch: false,
      selectedUnits: [],
      units: [],
      unresolvedBlockers: [
        { code: 'roster_maximum', severity: 'blocker', message },
      ],
    }),
  ).toBe(message);
});

it('does not call a unit unfit while its readiness is being checked', () => {
  expect(
    missionReason({
      canLaunch: false,
      selectedUnits: [],
      units: [],
      unresolvedBlockers: [],
      loading: true,
    }),
  ).toBe('Checking readiness…');
});
