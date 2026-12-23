import {
  createInProcessApiFetch,
  initializeInProcessApiDatabase,
} from '@/lib/campaign/fastForward/inProcessApiRouter';
import { writeCampaignUnitConstruction } from '@/services/campaignPersistence/CampaignUnitConstructionStore';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { ForceType } from '@/types/force';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';

import atlas from '../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import { getForceRepository, resetForceRepository } from '../ForceRepository';
import { resetForceService } from '../ForceService';

beforeEach(initializeInProcessApiDatabase);
afterEach(() => {
  resetForceService();
  resetForceRepository();
  resetSQLiteService();
});

it('uses the campaign and roster link together for force totals across swaps and reassignment', async () => {
  const db = getSQLiteService().getDatabase();
  const repo = getForceRepository();
  const created = repo.createForce({
    name: 'Test force',
    forceType: ForceType.Lance,
  });
  const force = () => repo.getForceById(created.id!)!;
  const [first, second] = force().assignments;
  const link = async (id: string, unitId: string, campaignId?: string) => {
    const response = await createInProcessApiFetch()(
      '/api/forces/assignments/' + id,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          unitId,
          rosterUnitId: campaignId && 'same-slot',
          campaignId,
        }),
      },
    );
    expect(response.ok).toBe(true);
  };
  const firstCopy = { ...atlas, tonnage: 95 };
  const secondCopy = { ...atlas, id: 'custom-removed' };
  writeCampaignUnitConstruction(db, {
    campaignId: 'one',
    unitId: 'same-slot',
    unitRef: atlas.id,
    unitSource: 'canonical',
    data: JSON.stringify(firstCopy),
  });
  writeCampaignUnitConstruction(db, {
    campaignId: 'two',
    unitId: 'same-slot',
    unitRef: secondCopy.id,
    unitSource: 'custom',
    sourceVersion: 2,
    data: JSON.stringify(secondCopy),
  });
  await link(first.id, atlas.id, 'one');
  await link(second.id, secondCopy.id, 'two');
  const expected = {
    complete: true,
    totalBV: calculateUnitBV(firstCopy) + calculateUnitBV(secondCopy),
    totalTonnage: 195,
  };
  expect(force().stats).toMatchObject(expected);
  expect(repo.swapAssignments(first.id, second.id).success).toBe(true);
  expect(force().stats).toMatchObject(expected);
  expect(repo.clearAssignment(first.id).success).toBe(true);
  expect(force().stats.totalTonnage).toBe(95);
  await link(second.id, atlas.id);
  expect(force().stats.totalTonnage).toBe(100);
  await link(second.id, atlas.id, 'two');
  expect(force().stats.complete).toBe(false);
  await link(second.id, atlas.id, 'one');
  db.prepare(
    'DELETE FROM campaign_unit_construction WHERE campaign_id = ?',
  ).run('one');
  expect(force().stats.complete).toBe(false);
});
