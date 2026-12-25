/** A co-op mission tells the shared company's aircraft what bombs it has. */
import assert from 'node:assert/strict';

import {
  readCampaign,
  saveCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';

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

it('opens with the bombs in the stores', async () => {
  fixture = await openRevisionFixture(() => ({
    host: [{ unitId: 'unit-bomber', unitRef: 'aerospace:stuka-stu-k5' }],
    guest: [{ unitId: 'unit-mech', unitRef: 'atlas-as7-d' }],
  }));
  const stored = readCampaign(fixture.campaignId);
  assert.ok(stored.kind === 'ok');
  const { record } = stored;
  const lot = (partId: string, quantity: number) => ({
    inventoryId: partId,
    partId,
    partName: partId,
    quantity,
    source: 'manual' as const,
    acquiredAt: record.body.updatedAt,
  });
  const saved = saveCampaign(
    {
      ...record,
      body: {
        ...record.body,
        partsInventory: [
          lot('ammo-stores-0-bomb-he', 6),
          lot('ammo-stores-0-bomb-cluster', 1),
        ],
      },
    },
    record.version,
  );
  assert.equal(saved.kind, 'ok', JSON.stringify(saved));

  const response = await post(fixture.request, fixture.host);
  assert.equal(response.status, 201, JSON.stringify(response.body));
  const { matchId } = CreatedSchema.parse(response.body);
  const units = await launchedUnits(fixture.store, matchId);
  expect(units.get('unit-bomber')?.campaignCondition?.bombs).toEqual({
    he: 6,
    cluster: 1,
  });
  expect(units.get('unit-mech')?.campaignCondition).not.toHaveProperty('bombs');
});
