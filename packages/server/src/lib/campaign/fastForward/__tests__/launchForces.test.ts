import { materializeCampaignMissionEncounter } from '@/lib/campaign/encounter/materializeCampaignMissionEncounter';
import { createAssignedForceWithUnits } from '@/lib/campaign/encounter/materializeCampaignMissionEncounter.rest';
import { resumeLaunchCleanup } from '@/lib/campaign/encounter/provisionalRequests';
/**
 * Launching a contract battle against the real routes and database: one
 * request for each of the two forces, and what a lost or refused one leaves.
 */
import { readyCanonicalCatalog } from '@/lib/campaign/readiness/canonicalCatalogAdmission';
import { getEncounterService } from '@/services/encounter/EncounterService';
import { writeEncounterStatus } from '@/services/encounter/encounterStatusWrite';
import { getForceRepository } from '@/services/forces/ForceRepository';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';
import { EncounterStatus, type IEncounter } from '@/types/encounter';
import { ForceType } from '@/types/force';
import { PilotType } from '@/types/pilot';
import { ASK_AGAIN_AFTER_MS } from '@/utils/loadJson';

import {
  createInProcessApiFetch,
  initializeInProcessApiDatabase,
} from '../inProcessApiRouter';

const api = createInProcessApiFetch();
const REFS = ['locust-lct-1v', 'hunchback-hbk-4g', 'marauder-mad-3r'];
let requests: string[];
/** What a pause takes, as a part of its time. */
let clock: number;

beforeAll(initializeInProcessApiDatabase);
beforeEach(() => {
  requests = [];
  clock = 1;
  for (const { id } of getForceRepository().getAllForces())
    getForceRepository().deleteForce(id);
  // The pause before a silent server is asked again takes no time.
  const { setTimeout } = globalThis;
  jest
    .spyOn(globalThis, 'setTimeout')
    .mockImplementation(((run: () => void, ms?: number) =>
      setTimeout(
        run,
        ms === ASK_AGAIN_AFTER_MS ? 0 : (ms ?? 0) * clock,
      )) as typeof globalThis.setTimeout);
});
afterEach(() => jest.restoreAllMocks());

/**
 * The server, which loses the answer to the `lost`th new force; it got the
 * request before that if `works`. The first question after it fails as well.
 */
function server(lost = 0, works = true): typeof fetch {
  let created = 0;
  let down = false;
  return (async (input: string, init?: RequestInit) => {
    requests.push(`${init?.method ?? 'GET'} ${input}`);
    if (down) {
      down = false;
      throw new TypeError('Failed to fetch');
    }
    if (input !== '/api/forces' || ++created !== lost) return api(input, init);
    down = true;
    const response = works ? await api(input, init) : null;
    return {
      ok: true,
      status: 201,
      json: async () => {
        await response?.json();
        throw new TypeError('network error');
      },
    };
  }) as typeof fetch;
}

const pilot = (name: string) =>
  getPilotRepository().create({
    identity: { name },
    type: PilotType.Persistent,
    skills: { gunnery: 4, piloting: 5 },
  }).id;

const launch = (
  fetchImpl: typeof fetch,
  pilotId = pilot('Anna'),
  waiting: {
    onSilent?: (sentence: string | null) => void;
    left?: AbortSignal;
  } = {},
) => {
  const contract = createContract({
    id: 'contract-1',
    name: 'Border Raid',
    employerId: 'Davion',
    targetId: 'Kurita',
    status: MissionStatus.ACTIVE,
  });
  return materializeCampaignMissionEncounter({
    campaign: {
      id: 'campaign-1',
      name: 'Gray Dawn',
      currentDate: new Date('3025-06-15T00:00:00.000Z'),
      missions: new Map([[contract.id, contract]]),
      refitOrders: [],
    },
    missionId: contract.id,
    rosterUnits: REFS.map((unitRef, index) => ({
      unitId: `u${index}`,
      unitName: unitRef,
      chassisVariant: unitRef,
      pilotId: index === 0 ? pilotId : pilot(`Pilot ${index}`),
      unitRef,
      readiness: 'Ready',
    })),
    catalog: readyCanonicalCatalog(REFS),
    fetchImpl,
    ...waiting,
  });
};

/** The stored forces, oldest first, without their random ids. */
const stored = () =>
  [...getForceRepository().getAllForces()]
    .sort(
      (a, b) =>
        Number(b.name.startsWith('Gray')) - Number(a.name.startsWith('Gray')),
    )
    .map(({ name, forceType, assignments, stats }) => ({
      name,
      forceType,
      totalBV: stats.totalBV,
      units: assignments.flatMap(({ slot, unitId, position, rosterUnitId }) =>
        unitId ? [{ slot, unitId, position, rosterUnitId }] : [],
      ),
    }));

it('sends one request for each force and none to read it back', async () => {
  const { encounterId } = await launch(server());
  // Encounter, settings and both forces: all of it or nothing.
  expect(requests).toEqual([
    'POST /api/forces',
    'POST /api/forces',
    'POST /api/encounters',
  ]);
  expect(getEncounterService().getEncounter(encounterId)).toMatchObject({
    name: 'Border Raid',
    status: EncounterStatus.Ready,
    playerForce: { unitCount: 3 },
    mapConfig: { terrain: 'clear' },
    victoryConditions: [{ type: 'destroy_all' }],
  });
  const [mine, enemy] = stored();
  expect(mine.units.map(({ unitId }) => unitId)).toEqual(REFS);
  expect(mine.units.map(({ rosterUnitId }) => rosterUnitId)).toEqual([
    'u0',
    'u1',
    'u2',
  ]);
  // Drawn from the Battle Value of all three.
  expect(enemy.totalBV).toBeGreaterThan(mine.totalBV * 0.8);
});

it.each([1, 2])(
  'goes on as if nothing happened when the answer to force %i is lost',
  async (lost) => {
    await launch(server());
    const usual = stored();
    for (const { id } of getForceRepository().getAllForces())
      getForceRepository().deleteForce(id);

    requests = [];
    await launch(server(lost));
    expect(stored()).toEqual(usual);
    expect(requests.filter((one) => one === 'POST /api/forces')).toHaveLength(
      2,
    );
  },
);

it('goes on as if nothing happened when the browser sends each force twice', async () => {
  await launch(server());
  const usual = stored();
  for (const { id } of getForceRepository().getAllForces())
    getForceRepository().deleteForce(id);

  const once = server();
  await launch((async (input: string, init?: RequestInit) => {
    if (input === '/api/forces') await once(input, init);
    return once(input, init);
  }) as typeof fetch);
  expect(requests.filter((one) => one === 'POST /api/forces')).toHaveLength(6);
  expect(stored()).toEqual(usual);
});

it('says that the server is silent until it answers', async () => {
  const said: (string | null)[] = [];
  await launch(server(2), undefined, {
    onSilent: (sentence) => said.push(sentence),
  });
  expect(said).toEqual([
    'The change got no answer. Check that MekStation is running. Trying again…',
    'Failed to create force. Check that MekStation is running. Trying again…',
    null,
  ]);
});

it('fails at once and says nothing more when the player leaves', async () => {
  const left = new AbortController();
  const said: (string | null)[] = [];
  let asked = 0;
  const silent = (async (input: string, init?: RequestInit) => {
    asked += 1;
    if (asked === 5) left.abort();
    // The clean-up goes on until the server answers.
    if (asked > 8) return api(input, init);
    throw new TypeError('Failed to fetch');
  }) as typeof fetch;
  await expect(
    launch(silent, undefined, {
      left: left.signal,
      onSilent: (sentence) => said.push(sentence),
    }),
  ).rejects.toThrow();
  expect(asked).toBeLessThan(8);
  await eventually(() => expect(asked).toBeGreaterThan(8));
  expect(said).toHaveLength(3);
  expect(said[2]).toBeNull();
});

it('fails without a force when the request never arrived, and works on a retry', async () => {
  await expect(launch(server(1, false))).rejects.toThrow(
    'The connection was lost before the change was stored. Try again.',
  );
  expect(stored()).toEqual([]);
  await launch(server());
  expect(stored()).toHaveLength(2);
});

/**
 * The real server, but the first `request` gets no answer, nor do the next
 * `silence` requests; the server did what it asked before that if `works`.
 * `onSilence` runs with each request that gets no answer.
 */
function cutAt(
  request: RegExp,
  works: boolean,
  { silence = 0, onSilence = () => undefined as void } = {},
): typeof fetch {
  let unanswered = -1;
  return (async (input: string, init?: RequestInit) => {
    const sent = `${init?.method ?? 'GET'} ${input}`;
    requests.push(sent);
    if (unanswered < 0 && request.test(sent)) {
      if (works) await api(input, init);
      unanswered = silence + 1;
    }
    if (unanswered <= 0) return api(input, init);
    unanswered -= 1;
    onSilence();
    throw new TypeError('Failed to fetch');
  }) as typeof fetch;
}

/** Waits for work that goes on after the launch has failed. */
async function eventually(check: () => void): Promise<void> {
  for (let tries = 0; ; tries += 1) {
    try {
      return check();
    } catch (error) {
      if (tries === 100) throw error;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }
}

const names = () => stored().map(({ name }) => name);
const encounters = () => getEncounterService().getAllEncounters().length;

describe('a launch that fails', () => {
  const MINE = 'Gray Dawn Border Raid Lance';
  let own: string;
  let before: number;
  beforeEach(() => {
    // The player's own force has the name of the one a launch makes.
    own =
      getForceRepository().createForce({
        name: MINE,
        forceType: ForceType.Lance,
      }).id ?? '';
    before = encounters();
  });

  async function expectOneOfEachAfterRetry(anna: string | undefined) {
    expect(getForceRepository().getForceById(own)).not.toBeNull();
    expect(getPilotRepository().exists(anna ?? '')).toBe(true);
    await launch(server(), anna);
    expect(names()).toHaveLength(3);
    expect(names().filter((name) => name === MINE)).toHaveLength(2);
    expect(encounters()).toBe(before + 1);
  }

  it('takes the player’s force back when the enemy’s never arrives', async () => {
    const anna = pilot('Anna');
    await expect(launch(server(2, false), anna)).rejects.toThrow(
      'The connection was lost before the change was stored. Try again.',
    );
    expect(names()).toEqual([MINE]);
    await expectOneOfEachAfterRetry(anna);
  });

  it('goes on when only the answer to the new encounter is lost', async () => {
    const { encounterId } = await launch(
      cutAt(/^POST \/api\/encounters$/, true, { silence: 2 }),
    );
    expect(encounters()).toBe(before + 1);
    expect(names()).toHaveLength(3);
    expect(getEncounterService().getEncounter(encounterId)?.status).toBe(
      EncounterStatus.Ready,
    );
  });

  it('stores one encounter when the browser sends it twice', async () => {
    await launch((async (input: string, init?: RequestInit) => {
      if (input === '/api/encounters') await api(input, init);
      return api(input, init);
    }) as typeof fetch);
    expect(encounters()).toBe(before + 1);
  });

  it('leaves no force when the new encounter never arrives', async () => {
    const anna = pilot('Anna');
    await expect(
      launch(cutAt(/^POST \/api\/encounters$/, false), anna),
    ).rejects.toThrow('The connection was lost before the change was stored.');
    expect(names()).toEqual([MINE]);
    expect(encounters()).toBe(before);
    await expectOneOfEachAfterRetry(anna);
  });

  it('leaves no encounter or force when the server refuses the encounter', async () => {
    const anna = pilot('Anna');
    const gone = (async (input: string, init?: RequestInit) => {
      if (input === '/api/encounters')
        for (const { id, name } of getForceRepository().getAllForces())
          if (name !== MINE) getForceRepository().deleteForce(id);
      return api(input, init);
    }) as typeof fetch;
    await expect(launch(gone, anna)).rejects.toThrow('Force not found');
    expect(names()).toEqual([MINE]);
    expect(encounters()).toBe(before);
    await expectOneOfEachAfterRetry(anna);
  });

  it.each(['before', 'after'])(
    'keeps nothing of a slow request the server reads only %s the clean-up',
    async (when) => {
      const anna = pilot('Anna');
      let slow: (() => Promise<unknown>) | undefined;
      let created = 0;
      let late: Response | undefined;
      const slowly = (async (input: string, init?: RequestInit) => {
        if (input !== '/api/forces') return api(input, init);
        if (init?.method === 'POST' && ++created === 2) {
          slow = async () => {
            late = (await api(input, init)) as Response;
          };
          throw new TypeError('Failed to fetch');
        }
        if (init?.method !== 'DELETE') return api(input, init);
        if (when === 'before') await slow?.();
        const answer = await api(input, init);
        if (when === 'after') await slow?.();
        return answer;
      }) as typeof fetch;
      await expect(launch(slowly, anna)).rejects.toThrow();
      expect(late?.ok).toBe(when === 'before');
      expect(names()).toEqual([MINE]);
      await expectOneOfEachAfterRetry(anna);
    },
  );

  it('asks again when the server cannot take the records back at first', async () => {
    const anna = pilot('Anna');
    let refused = 0;
    const busy = (async (input: string, init?: RequestInit) => {
      if (init?.method !== 'DELETE' || ++refused > 3) return api(input, init);
      return {
        ok: false,
        status: 500,
        json: async () => ({ error: 'database is locked' }),
      };
    }) as typeof fetch;
    const failing = cutAt(/^POST \/api\/encounters$/, false);
    await expect(
      launch(
        ((input: string, init?: RequestInit) =>
          init?.method === 'DELETE'
            ? busy(input, init)
            : failing(input, init)) as typeof fetch,
        anna,
      ),
    ).rejects.toThrow('The connection was lost');
    await eventually(() => expect(names()).toEqual([MINE]));
    expect(refused).toBe(4);
    await expectOneOfEachAfterRetry(anna);
  });

  it('says why it failed although the clean-up hangs, and asks again', async () => {
    clock = 0.01;
    const failing = cutAt(/^POST \/api\/encounters$/, false);
    let hung = 0;
    let givenUp = 0;
    let failed = false;
    const hangs = ((input: string, init?: RequestInit) => {
      if (init?.method !== 'DELETE') return failing(input, init);
      if (failed) return api(input, init);
      hung += 1;
      return new Promise((_answer, reject) => {
        init.signal?.addEventListener('abort', () => {
          givenUp += 1;
          reject(new Error('aborted'));
        });
      });
    }) as typeof fetch;
    await expect(launch(hangs)).rejects.toThrow('The connection was lost');
    failed = true;
    expect([hung, givenUp]).toEqual([1, 0]);
    await eventually(() => expect(names()).toEqual([MINE]));
  });

  it.each([
    ['their own', 1],
    ['the enemy’s', 2],
    ['the encounter', 3],
  ])(
    'leaves nothing when the player leaves while %s waits for the server',
    async (_what, request) => {
      const anna = pilot('Anna');
      const left = new AbortController();
      let created = 0;
      const silent = cutAt(/./, true, {
        silence: 6,
        onSilence: () => left.abort(),
      });
      await expect(
        launch(
          (async (input: string, init?: RequestInit) => {
            if (init?.method === 'POST') created += 1;
            return (created < request ? api : silent)(input, init);
          }) as typeof fetch,
          anna,
          { left: left.signal },
        ),
      ).rejects.toThrow();
      // The server had stored it, and answers again later.
      await eventually(() => expect(names()).toEqual([MINE]));
      await expectOneOfEachAfterRetry(anna);
    },
  );
});

describe('a clean-up that waits for a silent server', () => {
  /** Silent from the `nth` time it got `request`, which it still did, until `up`. */
  function silentFrom(request: RegExp, nth = 1) {
    let seen = 0;
    const state = {
      down: false,
      /** How often it was asked in vain to take the records back. */
      asked: 0,
      up: () => {
        state.down = false;
      },
      /** Runs when the server has judged what to take back. */
      onDiscarded: () => undefined as unknown,
      fetch: (async (input: string, init?: RequestInit) => {
        const sent = `${init?.method ?? 'GET'} ${input}`;
        if (request.test(sent) && ++seen === nth) {
          await api(input, init);
          state.down = true;
        }
        if (!state.down) {
          const answer = await api(input, init);
          if (sent === 'DELETE /api/forces') state.onDiscarded();
          return answer;
        }
        if (sent === 'DELETE /api/forces') state.asked += 1;
        throw new TypeError('Failed to fetch');
      }) as typeof fetch,
    };
    return state;
  }

  /** The player leaves while the last request waits; all of it is stored. */
  async function abandon(request = /^POST \/api\/forces$/, nth = 2) {
    const server = silentFrom(request, nth);
    const left = new AbortController();
    await expect(
      launch(server.fetch, undefined, {
        left: left.signal,
        onSilent: () => left.abort(),
      }),
    ).rejects.toThrow();
    const [mine, enemy] = getForceRepository()
      .getAllForces()
      .map(({ id, name }) => ({ id, name }))
      .sort((a) => (a.name.startsWith('Gray') ? -1 : 1));
    expect(names()).toHaveLength(2);
    return { server, mine: mine.id, enemy: enemy.id };
  }
  const forceIds = () =>
    getForceRepository()
      .getAllForces()
      .map(({ id }) => id);

  it('touches nothing of a second launch that succeeded meanwhile', async () => {
    const { server, mine, enemy } = await abandon();
    const { encounterId } = await launch(api);
    expect(forceIds()).toHaveLength(4);
    server.up();
    await eventually(() => expect(forceIds()).toHaveLength(2));
    expect(forceIds()).not.toContain(mine);
    expect(forceIds()).not.toContain(enemy);
    const encounter = getEncounterService().getEncounter(encounterId);
    expect(forceIds()).toEqual(
      expect.arrayContaining([
        encounter?.playerForce?.forceId,
        encounter?.opponentForce?.forceId,
      ]),
    );
    expect(encounter?.status).toBe(EncounterStatus.Ready);
  });

  const slotOf = (forceId: string) =>
    getForceRepository().getForceById(forceId)?.assignments[0].id ?? '';

  const status =
    (value: EncounterStatus) =>
    ({ id }: IEncounter) =>
      writeEncounterStatus(
        getSQLiteService().getDatabase(),
        id,
        value,
        `game-${id}`,
      );
  it.each<[string, (made: IEncounter) => unknown]>([
    ['is being played', status(EncounterStatus.Launched)],
    ['was played', status(EncounterStatus.Completed)],
    [
      'has another name',
      ({ id }) =>
        getEncounterService().updateEncounter(id, { name: 'My battle' }),
    ],
    [
      'has a changed force',
      ({ playerForce }) =>
        getForceRepository().updateAssignment(
          slotOf(playerForce?.forceId ?? ''),
          { unitId: 'atlas-as7-d' },
        ),
    ],
    [
      'belongs to a campaign',
      ({ id }) =>
        getSQLiteService()
          .getDatabase()
          .exec(
            `CREATE TABLE test_campaign AS SELECT '{"scenarioIds":["${id}"]}' AS data`,
          ),
    ],
  ])(
    'keeps a stored encounter and its forces when it %s by then',
    async (_what, use) => {
      const before = encounters();
      const { server, mine, enemy } = await abandon(
        /^POST \/api\/encounters$/,
        1,
      );
      const made = getEncounterService()
        .getAllEncounters()
        .find(({ playerForce }) => playerForce?.forceId === mine)!;
      try {
        use(made);
        const kept = getEncounterService().getEncounter(made.id);
        let taken = 0;
        server.onDiscarded = () => (taken += 1);
        server.up();
        await eventually(() => expect(taken).toBe(1));
        expect(encounters()).toBe(before + 1);
        expect(forceIds().sort()).toEqual([mine, enemy].sort());
        expect(getEncounterService().getEncounter(made.id)).toEqual(kept);
      } finally {
        getSQLiteService()
          .getDatabase()
          .exec('DROP TABLE IF EXISTS test_campaign');
      }
    },
  );

  it.each<[string, (forceId: string) => unknown]>([
    [
      'renamed',
      (id) => getForceRepository().updateForce(id, { name: 'My Lance' }),
    ],
    [
      'given another unit',
      (id) =>
        getForceRepository().updateAssignment(slotOf(id), {
          unitId: 'atlas-as7-d',
        }),
    ],
    [
      'put on another encounter',
      (id) => {
        const other = getEncounterService().createEncounter({ name: 'Mine' });
        getEncounterService().setPlayerForce(other.id ?? '', id);
      },
    ],
  ])('keeps a force the player has %s, and only that', async (_how, use) => {
    const { server, mine } = await abandon();
    use(mine);
    const kept = getForceRepository().getForceById(mine);
    server.up();
    await eventually(() => expect(forceIds()).toEqual([mine]));
    expect(getForceRepository().getForceById(mine)).toEqual(kept);
  });

  it('resumes an exhausted cleanup days later and keeps the next successful launch', async () => {
    localStorage.clear();
    const before = encounters();
    const { server, mine, enemy } = await abandon(
      /^POST \/api\/encounters$/,
      1,
    );
    expect(encounters()).toBe(before + 1);
    await eventually(() => expect(server.asked).toBe(60));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(server.asked).toBe(60);
    // Creating the next force used to expire every mark over a day old.
    jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 2 * 86_400_000);
    const { encounterId } = await launch(api);
    const saved = getEncounterService().getEncounter(encounterId);
    expect(saved?.status).toBe(EncounterStatus.Ready);
    const retry = jest.spyOn(global, 'fetch').mockImplementation(api);
    resumeLaunchCleanup();
    await eventually(() => expect(encounters()).toBe(before + 1));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(retry).toHaveBeenCalledWith(
      '/api/forces',
      expect.objectContaining({ method: 'DELETE' }),
    );
    expect(forceIds()).toHaveLength(2);
    expect(forceIds()).not.toContain(mine);
    expect(forceIds()).not.toContain(enemy);
    expect(getEncounterService().getEncounter(encounterId)).toEqual(saved);
  });

  it('takes back no force that a launch did not store', async () => {
    const own =
      getForceRepository().createForce({
        name: 'My Lance',
        forceType: ForceType.Lance,
      }).id ?? '';
    const answer = await api('/api/forces', {
      method: 'DELETE',
      body: JSON.stringify({ ids: [own, 'force-unknown'] }),
    });
    expect(answer.status).toBe(200);
    expect(forceIds()).toEqual([own]);
    const malformed = await api('/api/forces', {
      method: 'DELETE',
      body: JSON.stringify({ ids: own }),
    });
    expect(malformed.status).toBe(400);
  });
});

it('leaves no force behind when the server refuses a unit', async () => {
  await expect(launch(server(), 'nobody')).rejects.toThrow('Pilot not found');
  expect(requests).toEqual(['POST /api/forces', 'DELETE /api/forces']);
  expect(stored()).toEqual([]);
});

it('gives the Battle Value and the slots of late units as stored', async () => {
  const force = await createAssignedForceWithUnits({
    name: 'Alpha',
    units: REFS.map((unitRef, index) => ({
      unitRef,
      ...(index > 0 && { arrivesOnTurn: index + 4 }),
    })),
    fetchImpl: api,
    onSilent: jest.fn(),
  });
  const read = getForceRepository().getForceById(force.forceId);
  expect(force.totalBV).toBe(read?.stats.totalBV);
  expect(force.totalBV).toBeGreaterThan(0);
  expect(force.arrivals).toEqual({
    [read?.assignments[1].id ?? '']: 5,
    [read?.assignments[2].id ?? '']: 6,
  });
});

it('refuses more units than the formation has slots', async () => {
  const units = Array.from({ length: 5 }, () => ({ unitRef: REFS[0] }));
  const lance = { name: 'A', units, forceType: 'lance' as never };
  await expect(
    createAssignedForceWithUnits({
      ...lance,
      fetchImpl: api,
      onSilent: jest.fn(),
    }),
  ).rejects.toThrow('refusing to drop units');
  expect(stored()).toEqual([]);
});
