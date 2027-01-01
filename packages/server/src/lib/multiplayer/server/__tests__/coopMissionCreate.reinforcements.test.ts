/**
 * Forces that come to a co-op battle from elsewhere: the server rolls once on
 * the host's first launch and saves the results, and the next one opens the
 * battle under them.
 */
import assert from 'node:assert/strict';

import type {
  IBattleSite,
  IContractBattle,
  IReinforcementResult,
} from '@/types/campaign/ContractBattle';
import type { IContract } from '@/types/campaign/Mission';

import {
  newContractRules,
  recordContractResult,
} from '@/lib/campaign/contracts/contractCompletion';
import { climateFactsOf } from '@/lib/starmap/climateFacts';
import { loadStarMap } from '@/lib/starmap/starMap';
import {
  readCampaign,
  saveCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import { createContract } from '@/types/campaign/Mission';
import { CombatRole } from '@/types/campaign/scenario/scenarioTypes';
import { GameSide } from '@/types/gameplay';
import { siteProfile } from '@/utils/gameplay/battlefield/climate';

import { getCampaignHostRegistry } from '../CampaignHostRegistry';
import { coopReinforcementTerms } from '../coopReinforcements';
import {
  acceptFixtureParticipation,
  missionRequest,
} from './coopMissionCreate.fixture';
import {
  CreatedSchema,
  drawnBV,
  type IRevisionFixture,
  launchedUnits,
  openRevisionFixture,
  post,
} from './coopMissionCreate.revisionFixture';
import { saveMission } from './saveMission.test-helpers';

const GUEST_FORCE = 'force-guest';

let fixture: IRevisionFixture | undefined;

afterEach(async () => {
  await fixture?.close();
  fixture = undefined;
});

function savedBody() {
  const stored = readCampaign(fixture!.campaignId);
  assert.ok(stored.kind === 'ok');
  return stored.record;
}

const savedBattles = (): readonly IContractBattle[] => {
  const contract = savedBody().body.missions.find(
    ([id]) => id === 'mission-1',
  )?.[1];
  return (contract as IContract).battles ?? [];
};

const entryOf = () => {
  const entry = getCampaignHostRegistry().get(
    fixture!.request.coopCampaign.sessionId,
  );
  assert.ok(entry);
  return entry;
};

/**
 * A battle of the host's force whose dice give the guest's force this result,
 * in a campaign that has the option on or off.
 */
async function openBattle(
  result: IReinforcementResult['result'],
  {
    option = true,
    evaded = false,
    fatigue,
    site,
  }: {
    readonly option?: boolean;
    readonly evaded?: boolean;
    readonly fatigue?: number;
    readonly site?: IBattleSite;
  } = {},
): Promise<IContractBattle> {
  fixture = await openRevisionFixture(() => ({
    host: [{ unitId: 'unit-host', unitRef: 'atlas-as7-d' }],
    guest: [
      {
        unitId: 'unit-guest',
        unitRef: 'marauder-mad-3r',
        ...(fatigue !== undefined && { fatigue }),
      },
    ],
  }));
  const record = savedBody();
  const contract = createContract({
    id: 'mission-1',
    name: 'Raid',
    employerId: 'Davion',
    targetId: 'Kurita',
    systemId: 'Terra',
    startDate: '3025-07-01T12:00:00.000Z',
    endDate: '3025-10-01T12:00:00.000Z',
  });
  const bodyWith = (battle: IContractBattle) => ({
    ...record.body,
    options: { ...record.body.options, reinforcementsArriveLater: option },
    forces: record.body.forces.map(
      ([id, force]) =>
        [id, { ...force, parentForceId: undefined, subForceIds: [] }] as const,
    ) as unknown as typeof record.body.forces,
    missions: record.body.missions.map(
      ([id, mission]) =>
        [
          id,
          id === 'mission-1'
            ? {
                ...contract,
                ...newContractRules(contract, { useAtBScenarios: true }),
                battles: [battle],
              }
            : mission,
        ] as (typeof record.body.missions)[number],
    ),
  });
  // The dice also depend on the campaign's random id. A late force that got away
  // is the rarest result, one battle in 460: 3,000 held none once in 650 runs.
  const battles = Array.from(
    { length: 20_000 },
    (_, index): IContractBattle => ({
      id: `scn-${index}`,
      forceId: 'force-host',
      role: CombatRole.FRONTLINE,
      enemy: 'Kurita',
      scenarioType: 'standup',
      conditions: {},
      strengthPercent: 100,
      offeredOn: '3025-07-04',
      dueOn: '3025-07-10',
      ...(site && { site }),
    }),
  );
  const battle = option
    ? battles.find((one) => {
        const roll = coopReinforcementTerms(
          bodyWith(one),
          'mission-1',
          one,
          true,
        )?.roll(GUEST_FORCE);
        return roll?.result === result && !!roll.evaded === evaded;
      })
    : battles[0];
  assert.ok(battle, `no battle rolls ${result}`);
  const saved = saveCampaign(
    { ...record, body: bodyWith(battle) },
    record.version,
  );
  assert.equal(saved.kind, 'ok', JSON.stringify(saved));
  return battle;
}

/** The host's launch; `later`: other forces arrive later in this battle. */
function launchRequest(
  battleId: string,
  later = true,
  stayHome?: 'guest' | 'host',
) {
  const body = missionRequest(entryOf());
  return {
    ...body,
    config: { ...body.config, scenarioId: battleId },
    coopCampaign: {
      ...body.coopCampaign,
      ...(later && { forcesArriveLater: true }),
      contributions: body.coopCampaign.contributions.map((one) =>
        stayHome &&
        one.forceId === (stayHome === 'host' ? 'force-host' : GUEST_FORCE)
          ? { ...one, choice: 'command-hq' as const }
          : one,
      ),
    },
    unitBootstrap: body.unitBootstrap.filter(
      ({ unitId }) =>
        !stayHome ||
        (stayHome === 'host'
          ? unitId === 'unit-guest'
          : unitId !== 'unit-guest'),
    ),
  };
}

const launch = (...choice: Parameters<typeof launchRequest>) =>
  post(launchRequest(...choice), fixture!.host);

async function opened(reply: Awaited<ReturnType<typeof post>>) {
  assert.equal(reply.status, 201, JSON.stringify(reply.body));
  const { matchId } = CreatedSchema.parse(reply.body);
  return { matchId, units: await launchedUnits(fixture!.store, matchId) };
}

const ROLLED = {
  status: 200,
  body: { rolled: [GUEST_FORCE] },
  headers: expect.anything(),
};

it('rolls once, saves the result and opens the battle on the next launch', async () => {
  const { id } = await openBattle('late');
  expect(await launch(id)).toEqual(ROLLED);
  const [rolled] = savedBattles();
  expect(rolled.reinforcements).toEqual({
    [GUEST_FORCE]: {
      result: 'late',
      delay: expect.any(Number),
      unitIds: ['unit-guest'],
    },
  });
  expect(
    (await fixture!.store.listMatches()).filter((meta) => meta.coopMission),
  ).toEqual([]);

  // The choice stands without being sent again, as after a reload.
  const request = launchRequest(id, false);
  const { matchId, units } = await opened(await post(request, fixture!.host));
  expect(units.get('unit-host')?.arrivesOnTurn).toBeUndefined();
  expect(units.get('unit-guest')?.arrivesOnTurn).toBeGreaterThan(1);
  const again = await opened(await post(request, fixture!.host));
  expect(again.matchId).toBe(matchId);
  expect(savedBattles()[0].reinforcements).toEqual(rolled.reinforcements);
});

it('rolls nothing for a battle that is fought under an earlier number', async () => {
  const { id } = await openBattle('late');
  // The first launch starts every force on the map, so it rolls nothing.
  await opened(await launch(id, false));
  const contract = savedBody().body.missions.find(
    ([mission]) => mission === 'mission-1',
  )?.[1] as IContract;
  saveMission(
    fixture!.campaignId,
    recordContractResult(contract, {
      matchId: 'fought-alone',
      appliedOn: '3025-07-05T12:00:00.000Z',
      result: 'victory',
    }),
  );
  expect(await launch(id)).toMatchObject({
    status: 409,
    body: { code: 'COOP_MISSION_BATTLE_RUNNING' },
  });
  expect(savedBattles()[0].reinforcements).toBeUndefined();
});

it('answers two launches at once with one roll', async () => {
  const { id } = await openBattle('late');
  const replies = await Promise.all([launch(id), launch(id)]);
  expect(replies).toContainEqual(ROLLED);
  expect(Object.keys(savedBattles()[0].reinforcements ?? {})).toEqual([
    GUEST_FORCE,
  ]);
  expect(replies.filter(({ status }) => status === 200)).toHaveLength(1);
});

it.each([
  ['the host lets all start on the map', true, false],
  ['the campaign does not use the option', false, true],
] as const)('rolls nothing when %s', async (_, option, later) => {
  const { id } = await openBattle('late', { option });
  const { units } = await opened(await launch(id, later));
  expect(units.get('unit-guest')?.arrivesOnTurn).toBeUndefined();
  expect(savedBattles()[0].reinforcements).toBeUndefined();
});

it('sizes the enemy without the units that arrive later', async () => {
  const strength = async (later: boolean): Promise<number> => {
    const { id } = await openBattle('late');
    if (later) await launch(id);
    const { units } = await opened(await launch(id, later));
    const enemies = [...units.values()].filter(
      ({ side }) => side === GameSide.Opponent,
    );
    await fixture!.close();
    fixture = undefined;
    return drawnBV(enemies, 'Kurita', 3025);
  };
  // Atlas AS7-D 1,897 and Marauder MAD-3R 1,363.
  const [alone, both] = [await strength(true), await strength(false)];
  expect(alone / 1897).toBeGreaterThan(0.85);
  expect(alone / 1897).toBeLessThan(1.15);
  expect(both / 3260).toBeGreaterThan(0.85);
  expect(both / 3260).toBeLessThan(1.15);
});

it('leaves a force that was turned back at home, and its player too', async () => {
  const { id } = await openBattle('turnedBack');
  expect(await launch(id)).toEqual(ROLLED);
  const refused = await launch(id);
  expect(refused.status).toBe(409);
  expect(JSON.stringify(refused.body)).toContain('turned back');
  const { units } = await opened(await launch(id, true, 'guest'));
  expect(units.has('unit-guest')).toBe(false);
});

it('gives a caught force a battle of its own', async () => {
  const { id } = await openBattle('intercepted');
  expect(await launch(id)).toEqual(ROLLED);
  const own = savedBattles().find(({ interceptedFrom }) => interceptedFrom);
  expect(own).toMatchObject({
    forceId: GUEST_FORCE,
    interceptedFrom: { battleId: id, unitIds: ['unit-guest'] },
  });
  const entry = entryOf();
  const guest = entry
    .getParticipationRecords('mission-1')
    .find(({ playerId }) => playerId !== fixture!.host.playerId);
  assert.ok(guest);
  await acceptFixtureParticipation(entry, [
    {
      playerId: fixture!.host.playerId,
      forceId: 'force-host',
      choice: 'command-hq',
    },
    { playerId: guest.playerId, forceId: GUEST_FORCE, choice: 'deploy' },
  ]);
  const { units } = await opened(await launch(own!.id, false, 'host'));
  expect(units.get('unit-guest')?.arrivesOnTurn).toBeUndefined();
  expect(units.has('unit-host')).toBe(false);
});

it('keeps the site of a battle in the record and finds hills near it', async () => {
  await loadStarMap();
  const site: IBattleSite = {
    profile: siteProfile(
      climateFactsOf('terra', new Date('3025-07-04T00:00:00.000Z')),
      1,
      {},
      8,
    ),
    seed: 1,
    siteNumber: 1,
    generatorVersion: 1,
  };
  const { id } = await openBattle('intercepted', { site });
  expect(await launch(id)).toEqual(ROLLED);
  const [first, own] = savedBattles();
  expect(first!.site).toEqual(site);
  const { climate, latitude, celsius } = site.profile;
  expect(own!.site).toMatchObject({
    siteNumber: 1,
    profile: { climate, latitude, celsius, landform: 'hills' },
  });
  expect(own!.site!.seed).not.toBe(site.seed);
});

it('tires a crew that got away once', async () => {
  const { id } = await openBattle('late', { evaded: true, fatigue: 0 });
  const fatigue = () =>
    savedBody().body.rosterProjection?.pilots.find(
      ({ pilotId }) => pilotId === 'pilot-unit-guest',
    )?.fatigue;
  await launch(id);
  const tired = fatigue();
  expect(tired).toBeGreaterThan(0);
  const { units } = await opened(await launch(id));
  expect(fatigue()).toBe(tired);
  // Its rounds count from its arrival; those of the crew on the map from round 1.
  expect(units.get('unit-guest')?.crewFatigue?.fromArrival).toBe(true);
  expect(units.get('unit-host')?.crewFatigue).not.toHaveProperty('fromArrival');
});

it('rolls nothing for a launch that is refused', async () => {
  const { id } = await openBattle('late');
  const body = missionRequest(entryOf());
  const refused = await post(
    {
      ...body,
      config: { ...body.config, scenarioId: id },
      coopCampaign: { ...body.coopCampaign, forcesArriveLater: true },
      unitBootstrap: body.unitBootstrap.map((unit) => ({
        ...unit,
        unitRef: 'locust-lct-1v',
      })),
    },
    fixture!.host,
  );
  expect(refused.status).toBeGreaterThanOrEqual(400);
  expect(savedBattles()[0].reinforcements).toBeUndefined();
});
