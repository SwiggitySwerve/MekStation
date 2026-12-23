/**
 * A contract holds several shared battles. Each one gets its own match, and a
 * retried launch still returns the match it already made.
 */
import assert from 'node:assert/strict';

import {
  newContractRules,
  recordContractResult,
} from '@/lib/campaign/contracts/contractCompletion';
import {
  readCampaign,
  saveCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import { createContract } from '@/types/campaign/Mission';

import { getCampaignHostRegistry } from '../CampaignHostRegistry';
import { missionRequest } from './coopMissionCreate.fixture';
import {
  CreatedSchema,
  launchedUnits,
  openRevisionFixture,
  post,
  type IRevisionFixture,
} from './coopMissionCreate.revisionFixture';

let fixture: IRevisionFixture | undefined;

afterEach(async () => {
  await fixture?.close();
  fixture = undefined;
});

it('starts a new match once the contract counts the last one', async () => {
  fixture = await openRevisionFixture(() => ({
    host: [{ unitId: 'unit-host', unitRef: 'atlas-as7-d' }],
    guest: [{ unitId: 'unit-guest', unitRef: 'marauder-mad-3r' }],
  }));
  const { campaignId, host, request, store } = fixture;
  const launch = async (body: unknown) => {
    const response = await post(body, host);
    assert.ok(response.status < 300, JSON.stringify(response.body));
    return CreatedSchema.parse(response.body).matchId;
  };
  const first = await launch(request);
  expect(await launch(request)).toBe(first);

  const stored = readCampaign(campaignId);
  assert.ok(stored.kind === 'ok');
  const contract = createContract({
    id: 'mission-1',
    name: 'Raid',
    employerId: 'davion',
    targetId: 'liao',
    startDate: '3025-07-01T12:00:00.000Z',
    endDate: '3025-10-01T12:00:00.000Z',
  });
  const saved = saveCampaign(
    {
      ...stored.record,
      body: {
        ...stored.record.body,
        missions: stored.record.body.missions.map(([id, mission]) => [
          id,
          id === 'mission-1'
            ? recordContractResult(
                { ...contract, ...newContractRules(contract) },
                {
                  matchId: first,
                  appliedOn: '3025-01-05T12:00:00.000Z',
                  result: 'victory',
                },
              )
            : mission,
        ]),
      },
    },
    stored.record.version,
  );
  assert.equal(saved.kind, 'ok', JSON.stringify(saved));

  const entry = getCampaignHostRegistry().get(request.coopCampaign.sessionId);
  assert.ok(entry);
  const next = missionRequest(entry);
  const second = await launch(next);
  expect(second).not.toBe(first);
  expect(await launch(next)).toBe(second);
  expect((await launchedUnits(store, second)).size).toBe(4);
});
