/**
 * The units of a solo launch, looked at once more before its battle is saved:
 * preparing it takes a while, in which any of them can become unable to go.
 */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { createCampaign, type ICampaign } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import {
  createGuestCoopSession,
  createHostCoopSession,
  type ICoopSession,
} from '@/types/campaign/CoopSession';

import { requireReadyUnits } from '../missionLaunchPage.guards';

const unit = (id: string): IRosterUnitProjection => ({
  unitId: id,
  unitName: `${id} 'Mech`,
  chassisVariant: 'AS7-D',
  unitRef: 'atlas-as7-d',
  pilotId: `${id}-pilot`,
  readiness: 'Ready',
});
const SENT = [unit('one'), unit('two')];
const ticket = (status: string) =>
  ({
    repairQueue: [
      {
        ticketId: 't',
        unitId: 'two',
        kind: 'armor',
        partsRequired: [],
        status,
      },
    ],
  }) as unknown as Partial<ICampaign>;

/** Checks both units after the second became `now` on this campaign. */
function check(
  now: Partial<IRosterUnitProjection> | null,
  rest: Partial<ICampaign> = {},
  authority?: Parameters<typeof requireReadyUnits>[3],
  launched: Pick<ICampaign, 'coopSession'> = rest,
) {
  useCampaignRosterStore.setState({
    units: now ? [SENT[0], { ...SENT[1], ...now }] : [SENT[0]],
    pilots: SENT.map(
      ({ pilotId }) =>
        ({
          pilotId,
          pilotName: pilotId,
          status: CampaignPilotStatus.Active,
        }) as ICampaignRosterEntry,
    ),
  });
  const open = { ...createCampaign('A', 'mercenary'), ...rest };
  return () => requireReadyUnits(SENT, launched, open, authority);
}
afterEach(() => useCampaignRosterStore.setState({ units: [], pilots: [] }));

it('refuses an empty seat even when it was empty at the solo launch click', () => {
  const empty = { ...SENT[0], pilotId: undefined };
  useCampaignRosterStore.setState({ units: [empty], pilots: [] });
  const open = createCampaign('A', 'mercenary');
  expect(() => requireReadyUnits([empty], open, open, undefined)).toThrow(
    /No pilot assigned/,
  );
});

const CHANGED = /^two 'Mech or its pilot changed while/;
const lost = {
  kind: 'journal',
  units: { one: 'operational', two: 'destroyed' },
} as const;

it.each<[string, RegExp, () => () => void]>([
  ['that left the roster', CHANGED, () => check(null)],
  ['with a new design', CHANGED, () => check({ unitRef: 'atlas-as7-k' })],
  ['with a new pilot', CHANGED, () => check({ pilotId: 'one-pilot' })],
  ['under repair', /repair ticket/, () => check({}, ticket('in-progress'))],
  ['the server lost', /is destroyed/, () => check({}, {}, lost)],
])('refuses a unit %s', (_name, words, launch) => {
  expect(launch()).toThrow(words);
});

it.each<[string, () => () => void]>([
  ['as they were sent', () => check({})],
  ['one of them damaged', () => check({ readiness: 'Damaged' })],
  ['one of them waiting for repair', () => check({}, ticket('queued'))],
  [
    'in co-op, where the server decides who goes',
    () => check(null, { coopSession: createHostCoopSession('ROOM1', 'm-1') }),
  ],
])('lets the units go %s', (_name, launch) => {
  expect(launch()).not.toThrow();
});

const HOST = createHostCoopSession('ROOM1', 'm-1');
it.each<[string, ICoopSession | undefined, ICoopSession | undefined]>([
  ['hosting began', undefined, HOST],
  ['hosting began without a match', undefined, createHostCoopSession('ROOM1')],
  ['the co-op session ended', HOST, undefined],
  [
    'the local room changed',
    createHostCoopSession('ROOM1'),
    createHostCoopSession('ROOM2'),
  ],
  ['another match took its place', HOST, createHostCoopSession('ROOM1', 'm-2')],
  ['the host is a guest now', HOST, createGuestCoopSession('m-1', 'ROOM1')],
])('refuses a launch when %s meanwhile', (_what, before, now) => {
  expect(
    check({}, { coopSession: now }, undefined, { coopSession: before }),
  ).toThrow(/^The co-op session of this campaign changed while/);
});

it('allows the same local room without a registered match', () => {
  const now = { coopSession: createHostCoopSession('ROOM1') };
  expect(
    check({}, now, undefined, { coopSession: createHostCoopSession('ROOM1') }),
  ).not.toThrow();
});

it('takes a new room code of the same match for the same session', () => {
  const now = { coopSession: createHostCoopSession('ROOM2', 'm-1') };
  expect(check({}, now, undefined, { coopSession: HOST })).not.toThrow();
});
