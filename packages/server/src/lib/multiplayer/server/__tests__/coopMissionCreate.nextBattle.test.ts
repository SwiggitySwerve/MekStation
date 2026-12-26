/**
 * A contract holds several shared battles. Each one gets its own match, and a
 * retried launch still returns the match it already made.
 */
import assert from 'node:assert/strict';

import type { IContractBattle } from '@/types/campaign/ContractBattle';

import {
  newContractRules,
  recordContractResult,
} from '@/lib/campaign/contracts/contractCompletion';
import {
  fieldedUnitTable,
  fieldedVehicleTable,
} from '@/lib/campaign/factionUnitTables';
import {
  readCampaign,
  saveCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import { createContract } from '@/types/campaign/Mission';
import { CombatRole } from '@/types/campaign/scenario/scenarioTypes';
import { GameSide } from '@/types/gameplay';
import { CONVOY_TRUCK } from '@/utils/gameplay/convoy/convoy';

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
  const entry = getCampaignHostRegistry().get(request.coopCampaign.sessionId);
  assert.ok(entry);
  entry.setHostChoices('mission-1', { ground: 'Heavy Woods' });
  const first = await launch(request);
  // The next battle has its own ground; nobody may read the old one there.
  expect(entry.getHostChoices('mission-1').ground).toBeUndefined();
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

  const next = missionRequest(entry);
  const second = await launch(next);
  expect(second).not.toBe(first);
  expect(await launch(next)).toBe(second);
  const sides = Array.from(
    (await launchedUnits(store, second)).values(),
    ({ side }) => side,
  );
  expect(sides.filter((side) => side === GameSide.Player)).toHaveLength(2);
  expect(sides).toContain(GameSide.Opponent);
});

it.each([
  ['standup', 50, 8, 0],
  ['convoy_interdiction', 50, 8, 4],
  // Four enemies and four trucks would be one more than half the map holds.
  ['convoy_interdiction', 1000, 2, 4],
])(
  'sizes the enemy of a %s at %i%% strength to the units both players send and to a map of radius %i, and adds %i trucks',
  async (scenarioType, strengthPercent, mapRadius, trucks) => {
    fixture = await openRevisionFixture(() => ({
      host: [{ unitId: 'unit-host', unitRef: 'atlas-as7-d' }],
      guest: [{ unitId: 'unit-guest', unitRef: 'marauder-mad-3r' }],
    }));
    const { campaignId, host, request, store } = fixture;
    const stored = readCampaign(campaignId);
    assert.ok(stored.kind === 'ok');
    const contract = createContract({
      id: 'mission-1',
      name: 'Raid',
      employerId: 'Davion',
      targetId: 'Kurita',
      startDate: '3025-07-01T12:00:00.000Z',
      endDate: '3025-10-01T12:00:00.000Z',
    });
    const battle: IContractBattle = {
      id: 'scn-1',
      forceId: 'force-host',
      role: CombatRole.FRONTLINE,
      enemy: 'Kurita',
      scenarioType,
      conditions: {},
      strengthPercent,
      offeredOn: '3025-07-04',
      dueOn: '3025-07-10',
    };
    const saved = saveCampaign(
      {
        ...stored.record,
        body: {
          ...stored.record.body,
          missions: stored.record.body.missions.map(([id, mission]) => [
            id,
            id === 'mission-1'
              ? {
                  ...contract,
                  ...newContractRules(contract, { useAtBScenarios: true }),
                  battles: [battle],
                }
              : mission,
          ]),
        },
      },
      stored.record.version,
    );
    assert.equal(saved.kind, 'ok', JSON.stringify(saved));
    const entry = getCampaignHostRegistry().get(request.coopCampaign.sessionId);
    assert.ok(entry);
    const body = missionRequest(entry);
    const response = await post(
      {
        ...body,
        config: { ...body.config, mapRadius, scenarioId: battle.id },
      },
      host,
    );
    assert.ok(response.status < 300, JSON.stringify(response.body));
    const { matchId } = CreatedSchema.parse(response.body);
    const opponents = [
      ...(await launchedUnits(store, matchId)).values(),
    ].filter(({ side }) => side === GameSide.Opponent);
    const enemies = opponents.filter(({ unitRef }) => unitRef !== CONVOY_TRUCK);
    expect(opponents).toHaveLength(enemies.length + trucks);
    if (mapRadius === 2) {
      expect(enemies).toHaveLength(3);
      return;
    }
    const year = Number(battle.offeredOn.slice(0, 4));
    const table = [fieldedUnitTable, fieldedVehicleTable].flatMap(
      (fielded) => fielded(battle.enemy, year).entries,
    );
    const enemyBV = enemies.reduce((sum, { unitRef }) => {
      const entry = table.find(({ sourceUnitId }) => sourceUnitId === unitRef);
      assert.ok(entry, `${unitRef} is not a Kurita unit`);
      return sum + entry.bv;
    }, 0);
    // Atlas AS7-D 1,897 and Marauder MAD-3R 1,363, at half strength.
    expect(enemyBV / 1630).toBeGreaterThan(0.85);
    expect(enemyBV / 1630).toBeLessThan(1.15);
  },
);
