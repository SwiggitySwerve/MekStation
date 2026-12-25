/**
 * A shared mission sends each pilot out with their own skills: those on the
 * pilot record, or those of a recruit's offer when there is no record yet.
 */
import assert from 'node:assert/strict';

import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { applyCampaignPilotRecords } from '@/services/pilots/campaignPilotRecords';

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

it('launches recorded pilots and recruits with their own skills, also on a retry', async () => {
  fixture = await openRevisionFixture(() => ({
    host: [
      { unitId: 'unit-ace', unitRef: 'atlas-as7-d' },
      {
        unitId: 'unit-recruit',
        unitRef: 'atlas-as7-d',
        recruit: { gunnery: 3, piloting: 4 },
      },
    ],
    guest: [{ unitId: 'unit-guest', unitRef: 'marauder-mad-3r' }],
  }));
  applyCampaignPilotRecords(getSQLiteService().getDatabase(), {
    campaignId: fixture.campaignId,
    pilots: [
      {
        pilotId: 'pilot-unit-ace',
        earned: 0,
        unspent: 0,
        recruit: { name: 'Ace', gunnery: 1, piloting: 2 },
      },
    ],
  });

  const response = await post(fixture.request, fixture.host);
  assert.equal(response.status, 201, JSON.stringify(response.body));
  const { matchId } = CreatedSchema.parse(response.body);
  const launched = await launchedUnits(fixture.store, matchId);
  const skills = (unitId: string) => {
    const unit = launched.get(unitId);
    return [unit?.gunnery, unit?.piloting];
  };
  expect(skills('unit-ace')).toEqual([1, 2]);
  expect(skills('unit-recruit')).toEqual([3, 4]);
  expect(skills('unit-guest')).toEqual([4, 5]);

  // The players read these on the map: the roster's names, never raw ids.
  const names = Array.from(launched.values(), (unit) => unit.name);
  expect(names.length).toBeGreaterThan(3);
  expect(names.filter((name) => /unit-|coop-|:/.test(name))).toEqual([]);

  const retry = await post(fixture.request, fixture.host);
  expect(retry.status).toBeLessThan(300);
  expect(CreatedSchema.parse(retry.body).matchId).toBe(matchId);
});

it("sends a vehicle out with the average of its crew's skills", async () => {
  fixture = await openRevisionFixture(() => ({
    host: [
      {
        unitId: 'unit-tank',
        unitRef: 'vehicles:manticore-heavy-tank',
        recruit: { gunnery: 5, piloting: 5 },
        crew: [
          { gunnery: 2, piloting: 4 },
          { gunnery: 2, piloting: 3 },
        ],
      },
    ],
    guest: [{ unitId: 'unit-guest', unitRef: 'marauder-mad-3r' }],
  }));

  const response = await post(fixture.request, fixture.host);
  assert.equal(response.status, 201, JSON.stringify(response.body));
  const { matchId } = CreatedSchema.parse(response.body);
  const tank = (await launchedUnits(fixture.store, matchId)).get('unit-tank');
  expect([tank?.gunnery, tank?.piloting]).toEqual([3, 4]);
});
