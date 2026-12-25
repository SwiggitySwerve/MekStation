/**
 * A shared mission sends each pilot out with their own abilities: those on
 * the server's pilot record, or those of a recruit's offer when there is no
 * record yet. A client cannot add any.
 */
import assert from 'node:assert/strict';

import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getPilotRepository } from '@/services/pilots';
import { applyCampaignPilotRecords } from '@/services/pilots/campaignPilotRecords';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

import { coopUnitIdentity } from '../coopMissionAdmission';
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

it('launches recorded pilots and recruits with their own abilities, also on a retry', async () => {
  fixture = await openRevisionFixture(() => ({
    host: [
      { unitId: 'unit-ace', unitRef: 'atlas-as7-d' },
      {
        unitId: 'unit-recruit',
        unitRef: 'atlas-as7-d',
        recruit: { gunnery: 3, piloting: 4, abilityIds: ['sniper'] },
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
  const pilots = getPilotRepository();
  assert.ok(
    pilots.addAbility('pilot-unit-ace', 'weapon_specialist', undefined, {
      kind: 'weapon_type',
      weaponTypeId: 'AC/20',
      displayLabel: 'AC/20',
    }).success,
  );
  assert.ok(pilots.addAbility('pilot-unit-ace', 'edge_when_tac').success);

  const forged = {
    ...fixture.request,
    unitBootstrap: fixture.request.unitBootstrap.map((unit) => ({
      ...unit,
      abilities: ['sniper'],
    })),
  };
  expect((await post(forged, fixture.host)).status).toBe(400);

  const response = await post(fixture.request, fixture.host);
  assert.equal(response.status, 201, JSON.stringify(response.body));
  const { matchId } = CreatedSchema.parse(response.body);
  const launched = await launchedUnits(fixture.store, matchId);
  expect(launched.get('unit-ace')).toMatchObject({
    abilities: expect.arrayContaining(['weapon_specialist', 'edge_when_tac']),
    designatedWeaponType: 'AC/20',
    edgePointsRemaining: 1,
  });
  expect(launched.get('unit-recruit')?.abilities).toEqual(['sniper']);
  expect(launched.get('unit-guest')).not.toHaveProperty('abilities');

  const retry = await post(fixture.request, fixture.host);
  expect(retry.status).toBeLessThan(300);
  expect(CreatedSchema.parse(retry.body).matchId).toBe(matchId);
});

// Stored match fingerprints hash this string, so a change to it would refuse
// a retried launch of every match stored before the change.
it('identifies a unit without abilities by the same string as before', () => {
  expect(
    coopUnitIdentity({
      unitId: 'unit-1',
      unitRef: 'atlas-as7-d',
      side: 'player',
      ownerPlayerId: 'host',
      name: 'Atlas 1',
      pilotRef: 'pilot-1',
      gunnery: 3,
      piloting: 4,
      startHex: { q: -2, r: 1 },
    }),
  ).toBe(
    '["unit-1","atlas-as7-d","player","host","Atlas 1","pilot-1",3,4,[-2,1]]',
  );
});

it('sends a recorded pilot out with no Edge points when the mission plays without Edge', async () => {
  fixture = await openRevisionFixture(() => ({
    host: [{ unitId: 'unit-ace', unitRef: 'atlas-as7-d' }],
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
  assert.ok(
    getPilotRepository().addAbility('pilot-unit-ace', 'edge_when_tac').success,
  );

  const response = await post(
    {
      ...fixture.request,
      config: { ...fixture.request.config, optionalRules: ['edge_off'] },
    },
    fixture.host,
  );
  assert.equal(response.status, 201, JSON.stringify(response.body));
  const { matchId } = CreatedSchema.parse(response.body);
  const ace = (await launchedUnits(fixture.store, matchId)).get('unit-ace');
  expect(ace?.abilities).toEqual(['edge_when_tac']);
  expect(ace).not.toHaveProperty('edgePointsRemaining');
});

it('sends every crew of a fatigue campaign out with its fatigue', async () => {
  fixture = await openRevisionFixture(() => ({
    host: [{ unitId: 'unit-ace', unitRef: 'atlas-as7-d', fatigue: 9 }],
    guest: [{ unitId: 'unit-guest', unitRef: 'marauder-mad-3r' }],
  }));

  const response = await post(fixture.request, fixture.host);
  assert.equal(response.status, 201, JSON.stringify(response.body));
  const { matchId } = CreatedSchema.parse(response.body);
  const launched = await launchedUnits(fixture.store, matchId);
  expect(launched.get('unit-ace')?.crewFatigue).toEqual({ points: 9 });
  expect(launched.get('unit-guest')?.crewFatigue).toEqual({ points: 0 });
  const opponents = Array.from(launched.values()).filter(
    (unit) => unit.side === 'opponent',
  );
  expect(opponents.length).toBeGreaterThan(0);
  for (const opponent of opponents) {
    expect(opponent.crewFatigue).toEqual({ points: 0 });
  }
});

it('sends the pilots of a campaign with Toughness out with their score', async () => {
  fixture = await openRevisionFixture(() => ({
    host: [{ unitId: 'unit-ace', unitRef: 'atlas-as7-d', toughness: 1 }],
    guest: [
      { unitId: 'unit-guest', unitRef: 'marauder-mad-3r', toughness: -1 },
    ],
  }));

  const response = await post(fixture.request, fixture.host);
  assert.equal(response.status, 201, JSON.stringify(response.body));
  const { matchId } = CreatedSchema.parse(response.body);
  const launched = Array.from(
    (await launchedUnits(fixture.store, matchId)).values(),
  );
  expect(
    launched.map(({ side, pilotToughness }) => [side, pilotToughness]).sort(),
  ).toEqual(
    [
      ...launched
        .filter(({ side }) => side === 'opponent')
        .map(() => ['opponent', undefined]),
      ['player', -1],
      ['player', 1],
    ].sort(),
  );
});

it("sends host's and guest's crews out with the skills of their unit's trade", async () => {
  const vehicle = {
    unitRef: 'atlas-as7-d',
    crewRole: CampaignPersonnelRole.VEHICLE_DRIVER,
    recruit: { gunnery: 3, piloting: 4 },
    tradeSkills: { 'Gunnery/Vehicle': 6, 'Piloting/Ground': 7 },
  };
  fixture = await openRevisionFixture(() => ({
    host: [
      { ...vehicle, unitId: 'unit-host' },
      {
        ...vehicle,
        unitId: 'unit-mek',
        crewRole: CampaignPersonnelRole.PILOT,
      },
    ],
    guest: [{ ...vehicle, unitId: 'unit-guest' }],
  }));

  const response = await post(fixture.request, fixture.host);
  assert.equal(response.status, 201, JSON.stringify(response.body));
  const { matchId } = CreatedSchema.parse(response.body);
  const launched = await launchedUnits(fixture.store, matchId);
  const asDriver = { gunnery: 6, piloting: 7 };
  expect(launched.get('unit-host')).toMatchObject(asDriver);
  expect(launched.get('unit-guest')).toMatchObject(asDriver);
  expect(launched.get('unit-mek')).toMatchObject(vehicle.recruit);
});

it("sends the named seats of host's and guest's 'Mechs out with their own skills", async () => {
  const tripod = {
    unitRef: 'ares-ars-v1-zeus',
    crewRole: CampaignPersonnelRole.PILOT,
    recruit: { gunnery: 5, piloting: 2 },
  };
  fixture = await openRevisionFixture(() => ({
    host: [{ ...tripod, unitId: 'unit-alone' }],
    guest: [
      {
        ...tripod,
        unitId: 'unit-guest',
        crew: [{ gunnery: 1, piloting: 7 }],
      },
    ],
  }));

  const response = await post(fixture.request, fixture.host);
  assert.equal(response.status, 201, JSON.stringify(response.body));
  const { matchId } = CreatedSchema.parse(response.body);
  const launched = await launchedUnits(fixture.store, matchId);
  const pilot = { gunnery: 5, piloting: 2 };
  expect(launched.get('unit-guest')).toMatchObject({
    crewType: 'SUPERHEAVY_TRIPOD',
    gunnery: 1,
    piloting: 2,
    crewSkills: [pilot, { gunnery: 1, piloting: 7 }, pilot],
  });
  // Nobody but the pilot is named there, so an older app can read it.
  expect(launched.get('unit-alone')).toMatchObject(pilot);
  expect(launched.get('unit-alone')).not.toHaveProperty('crewSkills');
});
