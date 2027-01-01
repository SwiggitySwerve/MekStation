/** Launching a contract battle: its own enemy, map, goal and encounter. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContractBattle } from '@/types/campaign/ContractBattle';

import {
  factionForceEntries,
  loadRatedForces,
  loadVehicleForces,
} from '@/constants/scenario/rats/factionForces';
import { coopMissionMatchConfig } from '@/lib/campaign/coop/coopMissionMatchConfig';
import { materializeCampaignMissionEncounter } from '@/lib/campaign/encounter/materializeCampaignMissionEncounter';
import { readyCanonicalCatalog } from '@/lib/campaign/readiness/canonicalCatalogAdmission';
import { loadStarMap } from '@/lib/starmap/starMap';
import { buildGameConfigFromEncounter } from '@/services/encounter/encounterToGameSession';
import { createDefaultCampaignOptions } from '@/types/campaign/createDefaultCampaignOptions';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';
import { CombatRole } from '@/types/campaign/scenario/scenarioTypes';
import { EncounterStatus, type IEncounter } from '@/types/encounter';
import { arrivalTurnsSchema } from '@/utils/gameplay/arrivalTurn';
import {
  GENERATOR_VERSION,
  generateBattlefield,
} from '@/utils/gameplay/battlefield/generate';

import type { MissionArrivals } from '../missionArrivals';

import { enemyForceName, selectBattleOpponents } from '../battleOpponents';
import { battleSetup } from '../buildEncounterFromScenario';
import { type IMissionBoard, missionBoard } from '../missionBoard';
import { galateaSite } from './contractSite.test-helpers';

jest.mock('@/utils/gameplay/battlefield/generate', () => {
  const actual = jest.requireActual<
    typeof import('@/utils/gameplay/battlefield/generate')
  >('@/utils/gameplay/battlefield/generate');
  return {
    ...actual,
    generateBattlefield: jest.fn(actual.generateBattlefield),
  };
});
const generate = jest.mocked(generateBattlefield);
const { generateBattlefield: realGenerate } = jest.requireActual<
  typeof import('@/utils/gameplay/battlefield/generate')
>('@/utils/gameplay/battlefield/generate');

beforeAll(loadStarMap);
beforeEach(() => generate.mockClear());

const BATTLE: IContractBattle = {
  id: 'scn-1',
  forceId: 'lance-1',
  role: CombatRole.FRONTLINE,
  enemy: 'Kurita',
  scenarioType: 'probe',
  conditions: {
    light: 'dusk',
    weather: 'fog',
    wind: 'strong',
    gravity: 0.8,
    temperature: 11,
    atmosphere: 'thin',
  },
  strengthPercent: 110,
  offeredOn: '3025-01-03',
  dueOn: '3025-01-09',
};

const bvOf = (units: readonly { readonly bv: number }[]) =>
  units.reduce((sum, { bv }) => sum + bv, 0);

it.each([
  ['Kurita', 1500, 1],
  ['Kurita', 5200, 4],
  ['Liao', 3000, 3],
  ['Wolf', 9000, 4],
  // Sixteen heavy 'Mechs: twelve enemies could not match them.
  ['Kurita', 24000, 16],
  ['Wolf', 40000, 24],
])('sizes a %s enemy to %i Battle Value', (enemy, playerBV, playerUnits) => {
  const request = {
    battle: { ...BATTLE, enemy },
    equipment: undefined,
    lances: undefined,
    playerBV,
    playerUnits,
    seed: 'c',
  };
  const units = selectBattleOpponents(request);
  expect(bvOf(units) / (playerBV * 1.1)).toBeGreaterThan(0.95);
  expect(bvOf(units) / (playerBV * 1.1)).toBeLessThan(1.05);
  expect(units.length).toBeLessThanOrEqual(2 * playerUnits);
  expect(selectBattleOpponents(request)).toEqual(units);
});

it.each([
  ['Steiner', 'LA'],
  ['Davion', 'FS'],
  ['Kurita', 'DC'],
  ['Marik', 'FWL'],
  ['Kell Hounds', 'MERC'],
  ['', 'PIR'],
])('fields only what %s has built in the year of the battle', (enemy, code) => {
  const built = new Map(
    factionForceEntries(code, 3025).map(
      ({ sourceUnitId, introductionYear }) => [sourceUnitId, introductionYear],
    ),
  );
  for (let game = 0; game < 25; game += 1) {
    const units = selectBattleOpponents({
      battle: { ...BATTLE, enemy },
      equipment: undefined,
      lances: undefined,
      playerBV: 5200,
      playerUnits: 4,
      seed: `game-${game}`,
    });
    for (const { unitRef } of units)
      expect(built.get(unitRef)).toBeLessThanOrEqual(3025);
  }
});

it('draws a well equipped enemy from other designs than a poor one', async () => {
  await loadRatedForces();
  const met = (equipment: number) => {
    const fielded = new Set(
      factionForceEntries('DC', 3052, equipment).map((e) => e.sourceUnitId),
    );
    const units = Array.from({ length: 20 }, (_, game) =>
      selectBattleOpponents({
        battle: { ...BATTLE, enemy: 'Kurita', offeredOn: '3052-01-01' },
        equipment,
        lances: undefined,
        playerBV: 5200,
        playerUnits: 4,
        seed: `game-${game}`,
      }),
    ).flat();
    expect(units.filter(({ unitRef }) => !fielded.has(unitRef))).toEqual([]);
    return units;
  };
  expect(met(0)).not.toEqual(met(5));
});

it.each([
  ['Kurita', 'House Kurita'],
  ['kurita', 'House Kurita'],
  ['Wolf', 'Clan Wolf'],
  ['Word of Blake', 'Word of Blake'],
  ['Pirates', 'Pirates'],
  ['', 'Pirates'],
])('names the force of the enemy "%s"', (enemy, name) => {
  expect(enemyForceName(enemy)).toBe(name);
});

it('sends at most two units against one, however strong it is', () => {
  const sizes = Array.from(
    { length: 40 },
    (_, game) =>
      selectBattleOpponents({
        battle: BATTLE,
        equipment: undefined,
        lances: undefined,
        playerBV: 3000,
        playerUnits: 1,
        seed: `game-${game}`,
      }).length,
  );
  expect(Math.max(...sizes)).toBe(2);
});

it('still fields the enemy of a campaign on a date before any unit was built', () => {
  expect(
    selectBattleOpponents({
      battle: { ...BATTLE, offeredOn: '2026-12-24' },
      equipment: undefined,
      lances: undefined,
      playerBV: 5200,
      playerUnits: 4,
      seed: 'c',
    }).length,
  ).toBeGreaterThan(1);
});

it('still fields one unit against a force lighter than any table entry', () => {
  expect(
    selectBattleOpponents({
      battle: { ...BATTLE, enemy: 'Wolf' },
      equipment: undefined,
      lances: undefined,
      playerBV: 100,
      playerUnits: 1,
      seed: 'c',
    }),
  ).toHaveLength(1);
});

/** Launches BATTLE with so many Marauders, and what the server was asked. */
async function launched(
  units: number,
  arrivals?: MissionArrivals,
  battle: IContractBattle = BATTLE,
  ownLance: readonly string[] = [],
  options?: ICampaign['options'],
) {
  const marauder = (unitId: string) => ({
    unitId,
    unitName: 'Marauder',
    chassisVariant: 'MAD-3R',
    pilotId: `p-${unitId}`,
    unitRef: 'marauder-mad-3r',
    readiness: 'Ready' as const,
  });
  const contract = createContract({
    id: 'contract-1',
    name: 'Border Raid',
    employerId: 'Davion',
    targetId: 'Kurita',
    status: MissionStatus.ACTIVE,
    // An engagement the player started earlier and never fought.
    scenarioIds: ['enc-own'],
  });
  const campaign: Pick<ICampaign, 'id' | 'name' | 'currentDate' | 'missions'> =
    {
      id: 'campaign-1',
      name: 'Gray Dawn',
      currentDate: new Date('3025-01-03T00:00:00.000Z'),
      missions: new Map([[contract.id, { ...contract, battles: [BATTLE] }]]),
    };
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  let forces = 0;
  const fetchImpl = jest.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, body: JSON.parse(String(init?.body ?? '{}')) });
      let payload: unknown = { success: true };
      if (url === '/api/forces')
        payload = {
          success: true,
          id: `force-${++forces}`,
          force: {
            id: `force-${forces}`,
            assignments: Array.from({ length: 36 }, (_, i) => ({
              id: `slot-${forces}-${i}`,
            })),
            stats: { totalBV: 1300 * units },
          },
        };
      if (url === '/api/campaigns/campaign-1/battle-value') {
        const { groups } = JSON.parse(String(init!.body)) as {
          groups: unknown[][];
        };
        payload = { battleValues: groups.map(({ length }) => 1300 * length) };
      }
      if (url === '/api/encounters')
        payload = { success: true, encounter: { id: 'enc-battle' } };
      return { ok: true, status: 200, json: async () => payload } as Response;
    },
  );

  const result = await materializeCampaignMissionEncounter({
    campaign: { ...campaign, refitOrders: [], options },
    missionId: contract.id,
    battle,
    arrivals,
    ownLance: ownLance.map(marauder),
    rosterUnits: Array.from({ length: units }, (_, index) =>
      marauder(`u${index + 1}`),
    ),
    catalog: readyCanonicalCatalog(['marauder-mad-3r']),
    fetchImpl: fetchImpl as unknown as typeof fetch,
  });
  return { result, calls };
}

/** The settings the encounter is created with. */
const settingsOf = (calls: Awaited<ReturnType<typeof launched>>['calls']) =>
  calls.find(({ url }) => url === '/api/encounters')!.body.settings as Record<
    string,
    unknown
  >;

/** The units sent with each force, the player's first. */
const unitsOf = (calls: Awaited<ReturnType<typeof launched>>['calls']) =>
  calls
    .filter(({ url }) => url === '/api/forces')
    .map(({ body }) => body.units as { unitId: string }[]);

const enemiesOf = (calls: Awaited<ReturnType<typeof launched>>['calls']) =>
  unitsOf(calls)[1].map(({ unitId }) => unitId);

it('opens a battle that names its site on the map made there for every unit', async () => {
  const site = await galateaSite();
  const allies = [{ unitRef: 'griffin-grf-1n', name: 'Griffin GRF-1N' }];
  const battle = { ...BATTLE, site, allies };
  const { result, calls } = await launched(9, lateUnits(9, 9), battle);
  expect(generate).toHaveBeenCalledTimes(1);
  // Nine units and the employer's one.
  const { board, origin } = (await missionBoard(battle, 10)) as IMissionBoard;
  expect(settingsOf(calls).mapConfig).toMatchObject({
    radius: 12,
    board,
    origin,
    // What a battle without a site is sent with stays.
    arrivals: { 'slot-1-8': 7 },
    terrain: 'light_woods',
    conditions: FELT,
  });
  expect(result).not.toHaveProperty('mapNote');
});

it('gives a convoy at a site the larger map and the goal of a convoy', async () => {
  const site = await galateaSite();
  const convoy = { ...BATTLE, scenarioType: 'convoy_interdiction' };
  const plain = settingsOf((await launched(4, undefined, convoy)).calls);
  const { calls } = await launched(4, undefined, { ...convoy, site });
  const { board } = (await missionBoard(
    { ...convoy, site },
    4,
  )) as IMissionBoard;
  expect(board.radius).toBeGreaterThan(
    ((await missionBoard({ ...BATTLE, site }, 4)) as IMissionBoard).board
      .radius,
  );
  expect(settingsOf(calls)).toMatchObject({
    mapConfig: { board, conditions: FELT },
    victoryConditions: (plain as { victoryConditions: object })
      .victoryConditions,
  });
});

it.each([
  ['no map', undefined, 'No map of this site could be made. '],
  [
    'an older generator',
    { generatorVersion: 0 },
    'MekStation makes maps differently ',
  ],
])('tells the player about %s', async (_name, older, note) => {
  if (!older)
    generate.mockImplementation((recipe) => ({
      ok: false,
      recipe: { ...recipe, generatorVersion: GENERATOR_VERSION },
      faults: [],
    }));
  const site = { ...(await galateaSite()), ...older };
  const { result, calls } = await launched(4, undefined, { ...BATTLE, site });
  generate.mockImplementation(realGenerate);
  expect(result.mapNote).toContain(note);
  const { mapConfig } = settingsOf(calls) as { mapConfig: object };
  if (older) expect(mapConfig).toHaveProperty('board');
  else
    expect(mapConfig).toEqual(settingsOf((await launched(4)).calls).mapConfig);
});

it('opens a new encounter with the battle’s map, goal and enemy', async () => {
  const { result, calls } = await launched(1);
  expect(result).toMatchObject({ encounterId: 'enc-battle', reused: false });
  const kurita = factionForceEntries('DC', 3025).map(
    ({ sourceUnitId }) => sourceUnitId,
  );
  const enemies = enemiesOf(calls);
  expect(enemies.length).toBeGreaterThan(0);
  enemies.forEach((unitId) => expect(kurita).toContain(unitId));
  expect(settingsOf(calls)).toMatchObject({
    mapConfig: {
      radius: 8,
      terrain: 'light_woods',
      conditions: FELT,
    },
    victoryConditions: [
      { type: 'cripple', threshold: 40 },
      { type: 'turn_limit', turnLimit: 10 },
    ],
  });
});

it('puts the troops of an enemy vehicle inside it', async () => {
  await loadVehicleForces();
  const options = {
    ...createDefaultCampaignOptions(),
    enemyMechLances: 0,
    enemyMixedLances: 0,
    enemyVehicleLances: 1,
  };
  let found: Record<string, unknown> | undefined;
  for (let n = 0; n < 40 && !found; n += 1) {
    const { calls } = await launched(
      4,
      undefined,
      { ...BATTLE, id: `scn-${n}` },
      [],
      options,
    );
    const design = Object.fromEntries(
      enemiesOf(calls).map((unitId, slot) => [`slot-2-${slot}`, unitId]),
    );
    const { mapConfig } = settingsOf(calls) as {
      mapConfig: { aboard?: Record<string, string> };
    };
    found = mapConfig.aboard;
    for (const [troops, vehicle] of Object.entries(mapConfig.aboard ?? {})) {
      expect(design[troops]).toMatch(/^(infantry|battlearmor):/);
      expect(design[vehicle]).toMatch(/^vehicles:/);
    }
  }
  expect(found).toBeDefined();
});

it('sends a whole company, against more than twelve, on a larger map', async () => {
  const { calls } = await launched(12);
  const [mine, enemies] = unitsOf(calls);
  expect(mine).toHaveLength(12);
  expect(enemies.length).toBeGreaterThan(12);
  expect(
    calls
      .filter(({ url }) => url === '/api/forces')
      .map(({ body }) => body.forceType),
  ).toEqual(['company', 'battalion']);
  expect(settingsOf(calls)).toMatchObject({ mapConfig: { radius: 10 } });
});

it('sends a very large force no more enemies than one formation holds', async () => {
  const trucks = { scenarioType: 'convoy_interdiction', isAttacker: true };
  const { calls } = await launched(30, undefined, { ...BATTLE, ...trucks });
  expect(enemiesOf(calls)).toHaveLength(36);
});

it.each([0, 1])(
  'makes room on the map for %i of the employer’s units, which bring no enemy',
  async (count) => {
    const allies = Array.from({ length: count }, () => ({
      unitRef: 'griffin-grf-1n',
      name: 'Griffin GRF-1N',
    }));
    const { calls } = await launched(8, undefined, { ...BATTLE, allies });
    const alone = await launched(8);
    expect(settingsOf(calls)).toMatchObject({
      mapConfig: { radius: 8 + count },
    });
    expect(unitsOf(calls)).toEqual(unitsOf(alone.calls));
  },
);

it('adds four trucks to the enemy of an interdiction, over a longer road', async () => {
  const { calls } = await launched(4, undefined, {
    ...BATTLE,
    scenarioType: 'convoy_interdiction',
    isAttacker: true,
  });
  // The forces are as strong as without the trucks.
  expect(enemiesOf(calls)).toEqual([
    ...enemiesOf((await launched(4)).calls),
    ...Array.from({ length: 4 }, () => 'vehicles:flatbed-truck'),
  ]);
  const encounter = settingsOf(calls);
  expect(encounter).toMatchObject({ mapConfig: { radius: 12 } });
  expect(encounter.victoryConditions).toEqual([
    { type: 'mission', mission: { kind: 'convoy', attacker: 'opponent' } },
  ]);
});

/** The units `from` to `to`, all arriving on turn 7. */
const lateUnits = (from: number, to: number): MissionArrivals =>
  new Map(
    Array.from({ length: to - from + 1 }, (_, i) => [
      `u${from + i}`,
      { turn: 7, delayed: false },
    ]),
  );

it('stores when the late units arrive, against an enemy that is all there', async () => {
  const arrivals = new Map([
    ...lateUnits(5, 7),
    ['u8', { turn: 16, delayed: true }] as const,
  ]);
  const { calls } = await launched(8, arrivals);
  const { mapConfig } = settingsOf(calls) as {
    mapConfig: { arrivals: Record<string, number> };
  };
  expect(arrivalTurnsSchema.parse(mapConfig.arrivals)).toEqual({
    'slot-1-4': 7,
    'slot-1-5': 7,
    'slot-1-6': 7,
    'slot-1-7': 16,
  });
});

it('meets the same enemy with one unit first and three late as with the whole lance', async () => {
  const whole = enemiesOf((await launched(4)).calls);
  // u1 is of the battle's lance; the other three of it stay home.
  const lance = ['u1', 'home-2', 'home-3', 'home-4'];
  const split = await launched(4, lateUnits(2, 4), BATTLE, lance);
  expect(enemiesOf(split.calls)).toEqual(whole);
  // Nor is it weaker when the three do not come at all.
  expect(
    enemiesOf((await launched(1, undefined, BATTLE, lance)).calls),
  ).toEqual(whole);
  // The lance as it is counts: one unit alone meets less.
  expect(
    enemiesOf((await launched(4, lateUnits(2, 4), BATTLE, ['u1'])).calls),
  ).not.toEqual(whole);
});

it('is not made stronger by a second lance that comes late, only by one that starts', async () => {
  const lance = ['u1', 'u2', 'u3', 'u4'];
  const whole = enemiesOf((await launched(4, undefined, BATTLE, lance)).calls);
  const late = await launched(8, lateUnits(5, 8), BATTLE, lance);
  expect(enemiesOf(late.calls)).toEqual(whole);
  const both = await launched(8, undefined, BATTLE, lance);
  expect(enemiesOf(both.calls)).not.toEqual(whole);
});

it('stores no arrivals when everybody starts on the map', async () => {
  const { calls } = await launched(4);
  expect(settingsOf(calls).mapConfig).not.toHaveProperty('arrivals');
});

it.each([
  ['base_attack', true, { kind: 'base', attacker: 'player' }],
  ['base_attack', false, { kind: 'base', attacker: 'opponent' }],
  ['breakthrough', true, { kind: 'breakthrough', attacker: 'player' }],
])(
  'fights a %s (attacking: %s) for its mission',
  (scenarioType, isAttacker, mission) => {
    const { victoryConditions } = battleSetup({
      ...BATTLE,
      scenarioType,
      isAttacker,
    });
    expect(victoryConditions).toEqual([
      { type: 'mission', mission },
      { type: 'turn_limit', turnLimit: expect.any(Number) },
    ]);
  },
);

it('keeps the goal of a base attack offered before missions', () => {
  expect(
    battleSetup({ ...BATTLE, scenarioType: 'base_attack' })
      .victoryConditions[0],
  ).toEqual({ type: 'cripple', threshold: 50 });
});

it.each<
  [
    name: string,
    held: readonly (string | undefined)[],
    unitId: string,
    reused: boolean,
    turn?: number,
    pilotId?: string | null,
  ]
>([
  ['the same units', ['u1'], 'marauder-mad-3r', true, undefined],
  ['fewer units', ['u1', 'u2'], 'marauder-mad-3r', false, undefined],
  ['other units', ['u2'], 'marauder-mad-3r', false, undefined],
  ['a unit from before its refit', ['u1'], 'marauder-mad-3d', false, undefined],
  [
    'units not taken from the roster',
    [undefined],
    'atlas-as7-d',
    true,
    undefined,
  ],
  ['a unit that then came later', ['u1'], 'marauder-mad-3r', false, 5],
  [
    'a unit with another pilot',
    ['u1'],
    'marauder-mad-3r',
    false,
    undefined,
    'p2',
  ],
  [
    'a unit without its pilot',
    ['u1'],
    'marauder-mad-3r',
    false,
    undefined,
    null,
  ],
])(
  'opened again for %s: the unfought encounter is kept only when it fields them',
  async (_name, held, unitId, reused, turn, pilotId = 'p1') => {
    const site = await galateaSite();
    const opened = { ...BATTLE, site, encounterId: 'enc-old' };
    const contract = createContract({
      id: 'contract-1',
      name: 'Border Raid',
      employerId: 'Davion',
      targetId: 'Kurita',
      status: MissionStatus.ACTIVE,
      scenarioIds: ['enc-old'],
    });
    const fetchImpl = jest.fn(
      async (input: RequestInfo | URL, _init?: RequestInit) => {
        const url = String(input);
        let payload: unknown = { success: true };
        if (url === '/api/encounters/enc-old')
          payload = {
            encounter: {
              playerForce: { forceId: 'force-old' },
              mapConfig: turn ? { arrivals: { 'old-0': turn } } : {},
            },
          };
        if (url === '/api/encounters/enc-old/validate')
          payload = { validation: { valid: true, errors: [], warnings: [] } };
        if (url === '/api/forces/force-old')
          payload = {
            force: {
              assignments: held.map((rosterUnitId, index) => ({
                id: `old-${index}`,
                rosterUnitId,
                unitId,
                pilotId,
              })),
            },
          };
        if (url === '/api/forces')
          payload = {
            success: true,
            id: 'force-new',
            force: {
              id: 'force-new',
              assignments: Array.from({ length: 12 }, (_, i) => ({
                id: `slot-${i}`,
              })),
              stats: { totalBV: 1300 },
            },
          };
        if (url === '/api/encounters')
          payload = { success: true, encounter: { id: 'enc-new' } };
        return { ok: true, status: 200, json: async () => payload } as Response;
      },
    );

    const result = await materializeCampaignMissionEncounter({
      campaign: {
        id: 'campaign-1',
        name: 'Gray Dawn',
        currentDate: new Date('3025-01-03T00:00:00.000Z'),
        missions: new Map([[contract.id, { ...contract, battles: [opened] }]]),
        refitOrders: [],
      },
      missionId: contract.id,
      battle: opened,
      rosterUnits: [
        {
          unitId: 'u1',
          unitName: 'Marauder',
          chassisVariant: 'MAD-3R',
          pilotId: 'p1',
          unitRef: 'marauder-mad-3r',
          readiness: 'Ready',
        },
      ],
      catalog: readyCanonicalCatalog(['marauder-mad-3r']),
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toMatchObject({
      reused,
      encounterId: reused ? 'enc-old' : 'enc-new',
    });
    // The encounter that is kept has its map already.
    expect(generate).toHaveBeenCalledTimes(reused ? 0 : 1);
    if (!reused) {
      const namesSentTo = (path: string) =>
        fetchImpl.mock.calls
          .filter(([url]) => url === path)
          .map(([, init]) => JSON.parse(String(init?.body)).name);
      const [encounterName] = namesSentTo('/api/encounters');
      expect(encounterName).toMatch(/^Border Raid: ./);
      expect(namesSentTo('/api/forces')).toEqual([
        'Gray Dawn Border Raid Lance',
        `House Kurita (${encounterName})`,
      ]);
    }
  },
);

const FELT = { light: 'dusk', fog: 'heavy_fog', wind: 'strong', gravity: 0.8 };

it('is fought in the light, weather, wind and gravity it was offered with', () => {
  const encounter: IEncounter = {
    id: 'enc-battle',
    name: 'Probe',
    status: EncounterStatus.Ready,
    optionalRules: [],
    createdAt: '',
    updatedAt: '',
    ...battleSetup(BATTLE),
  };
  expect(
    buildGameConfigFromEncounter(encounter).environmentalConditions,
  ).toMatchObject(FELT);
  expect(
    coopMissionMatchConfig(encounter).environmentalConditions,
  ).toMatchObject(FELT);
});
