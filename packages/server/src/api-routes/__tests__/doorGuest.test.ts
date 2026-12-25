/**
 * @jest-environment node
 */
import { DOOR_GUEST_HEADER } from '@/lib/server/homeDoorCampaign';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';

import { readableEncounters, recordFor } from '../doorGuest';

jest.mock('@/services/campaignPersistence/CampaignPersistenceService', () => ({
  readCampaign: jest.fn(),
}));

const host = { headers: {} };
const guest = (campaign: string) => ({
  headers: { [DOOR_GUEST_HEADER]: encodeURIComponent(campaign) },
});
const record = {
  campaignId: 'camp 1',
  body: { rngSeed: 7, missions: [['m', { scenarioIds: ['enc-1'] }]] },
} as never;

beforeEach(() =>
  jest
    .mocked(readCampaign)
    .mockImplementation((id) =>
      id === 'camp 1' ? { kind: 'ok', record } : { kind: 'not_found' },
    ),
);

it('lets a door guest read only the encounters their campaign names', () => {
  expect(readableEncounters(host)('enc-9')).toBe(true);
  const mayRead = readableEncounters(guest('camp 1'));
  expect(mayRead('enc-1')).toBe(true);
  expect(mayRead('enc-9')).toBe(false);
  expect(readableEncounters(guest(''))('enc-1')).toBe(false);
});

it('gives a door guest the record without the seed of the dice', () => {
  expect(recordFor(host, record)).toBe(record);
  const { body } = recordFor(guest('camp 1'), record);
  expect(body).not.toHaveProperty('rngSeed');
  expect(body.missions).toHaveLength(1);
});
