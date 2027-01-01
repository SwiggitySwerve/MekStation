/**
 * Using Generate Scenario again on an encounter deletes the opponent it
 * replaces, but only one the player left alone and nothing else uses.
 *
 * Runs the real client function against the real API handlers and database.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import Database from 'better-sqlite3';
import { createMocks, type RequestMethod } from 'node-mocks-http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { IGeneratedScenario } from '@/types/scenario';

import { skipPauses } from '@/__tests__/integration/storeApi.test-helpers';
import { jsonResponse } from '@/lib/campaign/encounter/__tests__/materializeCampaignMissionEncounter.test-helpers';
import {
  createInProcessApiFetch,
  initializeInProcessApiDatabase,
} from '@/lib/campaign/fastForward/inProcessApiRouter';
import { applyGeneratedScenario } from '@/pages-modules/gameplay/encounters/applyGeneratedScenario';
import forceHandler from '@/pages/api/forces/[id]';
import pilotHandler from '@/pages/api/pilots/[id]';
import pilotsHandler from '@/pages/api/pilots/index';
import { getEncounterService } from '@/services/encounter/EncounterService';
import { writeEncounterStatus } from '@/services/encounter/encounterStatusWrite';
import { prepareGeneratedOpponent } from '@/services/encounter/generatedOpponentRequest';
import { generatedOpponentTarget } from '@/services/encounter/generatedOpponentTarget';
import { noteProvisional } from '@/services/encounter/provisionalRecords';
import { getForceRepository } from '@/services/forces/ForceRepository';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { EncounterStatus, TerrainPreset } from '@/types/encounter';
import { ForceType } from '@/types/force';
import { PilotType } from '@/types/pilot';
import { BiomeType } from '@/types/scenario';
import { generateUUID, newRecordId } from '@/utils/uuid';

const SCENARIO = {
  opFor: {
    metadata: { faction: 'davion' },
    units: ['atlas-as7-d', 'locust-lct-1v'].map((sourceUnitId, index) => ({
      sourceUnitId,
      pilot: { name: `Generated ${index}`, gunnery: 4, piloting: 5 },
    })),
  },
  mapPreset: { biome: BiomeType.Plains, radius: 8 },
} as unknown as IGeneratedScenario;

const scratch = mkdtempSync(join(tmpdir(), 'generated-opponent-'));
const matchDb = join(scratch, 'matches.db');
const previousMatchDb = process.env.MULTIPLAYER_DB_PATH;

beforeAll(() => {
  process.env.MULTIPLAYER_DB_PATH = matchDb;
  initializeInProcessApiDatabase();
  const api = createInProcessApiFetch();
  global.fetch = (async (input: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const [, kind, id] = /^\/api\/(forces|pilots)\/([^/]+)$/.exec(input) ?? [];
    const handler = id
      ? kind === 'forces'
        ? forceHandler
        : pilotHandler
      : input === '/api/pilots'
        ? pilotsHandler
        : undefined;
    if (!handler) return api(input, init);
    const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
      method: method as RequestMethod,
      headers: { host: 'localhost' },
      query: id ? { id } : {},
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    await handler(req, res);
    const status = res._getStatusCode();
    return { ok: status < 300, status, json: async () => res._getJSONData() };
  }) as typeof fetch;
});

afterAll(() => {
  if (previousMatchDb === undefined) delete process.env.MULTIPLAYER_DB_PATH;
  else process.env.MULTIPLAYER_DB_PATH = previousMatchDb;
  rmSync(scratch, { recursive: true, force: true });
});

afterEach(() => jest.restoreAllMocks());

const db = () => getSQLiteService().getDatabase();
const forces = () => getForceRepository();
const pilots = () => getPilotRepository();

function encounter(id: string) {
  const saved = getEncounterService().getEncounter(id);
  if (!saved) throw new Error('no encounter');
  return saved;
}

function newEncounter(): string {
  return getEncounterService().createEncounter({ name: 'Bridgehead' }).id ?? '';
}

const waiting = () => ({
  onSilent: jest.fn(),
  left: new AbortController().signal,
});
const generate = (id: string) =>
  applyGeneratedScenario(encounter(id), SCENARIO, waiting());

/** The encounter's opponent: its force id, filled slots and pilot ids. */
function opponent(id: string) {
  return forceWithPilots(encounter(id).opponentForce?.forceId ?? '');
}

function forceWithPilots(forceId: string) {
  const slots = forces().getForceById(forceId)?.assignments ?? [];
  const pilotIds = slots.flatMap((slot) =>
    slot.pilotId ? [slot.pilotId] : [],
  );
  return { forceId, slots, pilotIds };
}

type Opponent = ReturnType<typeof opponent>;

function exists({ forceId, pilotIds }: Opponent) {
  return {
    force: forces().getForceById(forceId) !== null,
    pilots: pilotIds.filter((pilotId) => pilots().exists(pilotId)).length,
  };
}

const KEPT = { force: true, pilots: 2 };
const CLEARED = { force: false, pilots: 0 };

/** Generates, lets `between` act on that opponent, then generates again. */
async function regenerateAfter(
  between: (old: Opponent, encounterId: string) => unknown,
) {
  const id = newEncounter();
  await generate(id);
  const old = opponent(id);
  expect(old.pilotIds).toHaveLength(2);
  await between(old, id);
  await generate(id);
  expect(opponent(id).forceId).not.toBe(old.forceId);
  expect(exists(opponent(id))).toEqual(KEPT);
  return exists(old);
}

const otherForce = () =>
  forces().createForce({ name: 'Other', forceType: ForceType.Lance }).id ?? '';

it('deletes an untouched opponent and its pilots, and nothing else', async () => {
  const mine = pilots().create({
    identity: { name: 'My Own Pilot' },
    type: PilotType.Persistent,
    skills: { gunnery: 3, piloting: 4 },
  }).id;
  const kept = otherForce();
  await expect(regenerateAfter(() => undefined)).resolves.toEqual(CLEARED);
  expect(pilots().exists(mine ?? '')).toBe(true);
  expect(forces().getForceById(kept)).not.toBeNull();
});

it.each<[string, (old: Opponent) => unknown]>([
  ['the force renamed', (o) => forces().updateForce(o.forceId, { name: 'X' })],
  [
    'the force described',
    (o) => forces().updateForce(o.forceId, { description: 'Mine now' }),
  ],
  [
    'a unit swapped out',
    (o) =>
      forces().updateAssignment(o.slots[0].id, { unitId: 'locust-lct-1v' }),
  ],
  [
    'two positions swapped',
    (o) => forces().swapAssignments(o.slots[0].id, o.slots[1].id),
  ],
  [
    'a slot note',
    (o) => forces().updateAssignment(o.slots[0].id, { notes: 'Flank' }),
  ],
  ['a pilot renamed', (o) => pilots().update(o.pilotIds[0], { name: 'Kai' })],
  [
    'a pilot retrained',
    (o) =>
      pilots().update(o.pilotIds[0], { skills: { gunnery: 2, piloting: 3 } }),
  ],
  ['a pilot wounded', (o) => pilots().update(o.pilotIds[0], { wounds: 1 })],
  ['a pilot ability', (o) => pilots().addAbility(o.pilotIds[0], 'iron-will')],
  ['pilot experience', (o) => pilots().addXp(o.pilotIds[0], 5)],
  [
    'a pilot mission',
    (o) =>
      db()
        .prepare('UPDATE pilots SET missions_completed = 1 WHERE id = ?')
        .run(o.pilotIds[0]),
  ],
])('keeps the old opponent after %s', async (_change, edit) => {
  await expect(regenerateAfter(edit)).resolves.toEqual(KEPT);
});

it.each<[string, (old: Opponent, encounterId: string) => unknown]>([
  [
    'another encounter uses the force',
    (_old, id) => getEncounterService().cloneEncounter(id, 'Copy'),
  ],
  [
    'another force holds one of the pilots',
    (o) => {
      const slot = forces().getForceById(otherForce())?.assignments[0];
      forces().updateAssignment(slot?.id ?? '', { pilotId: o.pilotIds[0] });
    },
  ],
  [
    'another force is under it',
    (o) =>
      forces().createForce({
        name: 'Sub',
        forceType: ForceType.Lance,
        parentId: o.forceId,
      }),
  ],
  [
    'a saved campaign names a pilot',
    (o) =>
      db()
        .prepare(
          `INSERT INTO campaigns (id, version, schema_version, name, faction_id,
             campaign_date, balance, saved_at, origin_device_id, payload)
           VALUES (?, 1, 1, 'n', 'f', '3025-01-15', 0, 'now', 'dev', ?)`,
        )
        .run(o.forceId, JSON.stringify({ pilot: o.pilotIds[1] })),
  ],
  [
    'a hosted match names a pilot',
    (o) => {
      const matches = new Database(matchDb);
      matches.exec('CREATE TABLE IF NOT EXISTS mp_matches (meta TEXT)');
      matches
        .prepare('INSERT INTO mp_matches VALUES (?)')
        .run(JSON.stringify({ pilotRef: o.pilotIds[0] }));
      matches.close();
    },
  ],
  [
    'a battle was launched with it on a since-removed copy',
    (_old, id) => {
      const copy = getEncounterService().cloneEncounter(id, 'Copy').id ?? '';
      writeEncounterStatus(db(), copy, EncounterStatus.Launched, 'game-1');
      db().prepare('DELETE FROM encounters WHERE id = ?').run(copy);
    },
  ],
])('keeps the old opponent when %s', async (_use, use) => {
  await expect(regenerateAfter(use)).resolves.toEqual(KEPT);
});

it('keeps an opponent that Generate Scenario did not mark', async () => {
  const id = newEncounter();
  const forceId = otherForce();
  getEncounterService().setOpponentForce(id, forceId);
  await generate(id);
  expect(opponent(id).forceId).not.toBe(forceId);
  expect(forces().getForceById(forceId)).not.toBeNull();
});

const recordAgain = (id: string, forceId: string) =>
  fetch(`/api/encounters/${id}/opponent-force`, {
    method: 'PUT',
    body: JSON.stringify({ forceId, generated: { mapConfig: { radius: 8 } } }),
  });

it('keeps the first mark and deletes nothing more on a repeated request', async () => {
  // Recording an edited opponent again must not accept the edit as generated.
  await expect(
    regenerateAfter(async (old, id) => {
      forces().updateForce(old.forceId, { name: 'Edited' });
      getEncounterService().updateEncounter(id, { mapConfig: { radius: 12 } });
      const edited = encounter(id);
      expect((await recordAgain(id, old.forceId)).status).toBe(200);
      expect(encounter(id)).toEqual(edited);
    }),
  ).resolves.toEqual(KEPT);

  const id = newEncounter();
  await generate(id);
  await generate(id);
  const after = counts();
  const repeated = await recordAgain(id, opponent(id).forceId);
  expect(repeated.status).toBe(200);
  expect(counts()).toEqual(after);
});

it('leaves the old opponent in place when applying fails halfway', async () => {
  skipPauses();
  const id = newEncounter();
  await generate(id);
  const old = opponent(id);
  const working = global.fetch;
  global.fetch = (async (input: string, init?: RequestInit) => {
    if (init?.method === 'PUT') throw new Error('offline');
    return working(input, init);
  }) as typeof fetch;
  try {
    await expect(generate(id)).rejects.toThrow('The connection was lost');
  } finally {
    global.fetch = working;
  }
  expect(opponent(id).forceId).toBe(old.forceId);
  expect(exists(old)).toEqual(KEPT);
});

it.each<[string, string, string | RegExp]>([
  [
    'inserting the mark fails',
    "BEFORE INSERT ON generated_opponents BEGIN SELECT RAISE(ABORT, 'mark refused'); END",
    /mark refused|Failed to set opponent force/,
  ],
  [
    'the mark is skipped',
    'BEFORE INSERT ON generated_opponents BEGIN SELECT RAISE(IGNORE); END',
    'Cannot mark the generated opponent',
  ],
  [
    'deleting an old pilot fails',
    "BEFORE DELETE ON pilots BEGIN SELECT RAISE(ABORT, 'delete refused'); END",
    'Cannot delete a replaced opponent pilot',
  ],
])(
  'rolls back the entire replacement when %s',
  async (_failure, trigger, error) => {
    skipPauses();
    const id = newEncounter();
    await generate(id);
    const old = opponent(id);
    getEncounterService().updateEncounter(id, { mapConfig: { radius: 12 } });
    const before = encounter(id);
    const totals = counts();
    await sentDuring(
      () => expect(generate(id)).rejects.toThrow(error),
      async (request, send) => {
        if (!request.startsWith('PUT ')) return send();
        db().exec(`CREATE TEMP TRIGGER refuse_replacement ${trigger}`);
        try {
          return await send();
        } finally {
          db().exec('DROP TRIGGER refuse_replacement');
        }
      },
    );
    expect(encounter(id)).toEqual(before);
    expect(exists(old)).toEqual(KEPT);
    expect(counts()).toEqual(totals);
    expect(
      db()
        .prepare(
          'SELECT force_id FROM generated_opponents WHERE encounter_id = ?',
        )
        .pluck()
        .all(id),
    ).toEqual([old.forceId]);

    await generate(id);
    expect(exists(old)).toEqual(CLEARED);
    expect(exists(opponent(id))).toEqual(KEPT);
    expect(counts()).toEqual(totals);
  },
);

it.each<[string, (id: string, forceId: string) => [string, string, object]]>([
  [
    'the player’s force',
    (id, forceId) => ['PUT', `/api/encounters/${id}/player-force`, { forceId }],
  ],
  [
    'the opponent',
    (id, forceId) => [
      'PUT',
      `/api/encounters/${id}/opponent-force`,
      { forceId },
    ],
  ],
  [
    'a generated opponent',
    (id, forceId) => {
      // Reach the force reader with a valid request, despite the broken design.
      const attemptId = generateUUID();
      const current = encounter(id);
      noteProvisional('force', [forceId], attemptId);
      prepareGeneratedOpponent(
        db(),
        attemptId,
        generatedOpponentTarget(current),
        forceId,
      );
      return [
        'PUT',
        `/api/encounters/${id}/opponent-force`,
        { forceId, generated: { mapConfig: current.mapConfig, attemptId } },
      ];
    },
  ],
  [
    'a new encounter’s force',
    (_id, playerForceId) => [
      'POST',
      '/api/encounters',
      {
        id: newRecordId('encounter'),
        name: 'Damaged',
        settings: { playerForceId },
      },
    ],
  ],
])(
  'stores no force with an unreadable design as %s, so the list still opens',
  async (_as, request) => {
    const id = newEncounter();
    const chosen = otherForce();
    const service = getEncounterService();
    service.setPlayerForce(id, chosen);
    service.setOpponentForce(id, chosen);
    const damaged = otherForce();
    db()
      .prepare(
        `INSERT INTO custom_units (id, chassis, variant, tonnage, tech_base,
           era, rules_level, unit_type, data, current_version, created_at,
           updated_at)
         VALUES ('custom-damaged', 'X', 'Y', 50, 'INNER_SPHERE',
           'LATE_SUCCESSION_WARS', 'STANDARD', 'BattleMech', '{damaged', 1,
           '2026-12-12', '2026-12-12')`,
      )
      .run();
    db()
      .prepare(
        `UPDATE force_assignments SET unit_id = 'custom-damaged'
         WHERE force_id = ?`,
      )
      .run(damaged);
    try {
      const before = service.getAllEncounters();
      const [method, path, body] = request(id, damaged);
      const answer = await fetch(path, { method, body: JSON.stringify(body) });
      expect(answer.status).toBe(500);
      expect(service.getAllEncounters()).toEqual(before);
    } finally {
      forces().deleteForce(damaged);
      db()
        .prepare("DELETE FROM custom_units WHERE id = 'custom-damaged'")
        .run();
    }
  },
);

it('refuses a malformed generated-opponent request', async () => {
  const id = newEncounter();
  const response = await fetch(`/api/encounters/${id}/opponent-force`, {
    method: 'PUT',
    body: JSON.stringify({
      forceId: otherForce(),
      generated: 7,
    }),
  });
  expect(response.status).toBe(400);
  expect(encounter(id).opponentForce).toBeFalsy();
});

/** Every request sent while `run` runs; `answer` may take its place. */
async function sentDuring(
  run: () => Promise<unknown>,
  answer: (
    request: string,
    send: () => Promise<Response>,
    signal: RequestInit['signal'],
  ) => Promise<Response> = (_request, send) => send(),
): Promise<string[]> {
  const sent: string[] = [];
  const api = global.fetch;
  global.fetch = (async (input: string, init?: RequestInit) => {
    const request = `${init?.method ?? 'GET'} ${input}`;
    sent.push(request);
    return answer(request, () => api(input, init), init?.signal);
  }) as typeof fetch;
  try {
    await run();
  } finally {
    global.fetch = api;
  }
  return sent;
}
const counts = () => [forces().getAllForces().length, pilots().list().length];

it.each<[string, (forceId: string, pilotId: string) => unknown]>([
  [
    'the force was renamed',
    (id) => forces().updateForce(id, { name: 'Mine now' }),
  ],
  ['a pilot was renamed', (_, id) => pilots().update(id, { name: 'Kai' })],
  [
    'the force has no creation mark',
    (id) =>
      db().prepare('DELETE FROM provisional_records WHERE id = ?').run(id),
  ],
  [
    'a pilot has no creation mark',
    (_, id) =>
      db().prepare('DELETE FROM provisional_records WHERE id = ?').run(id),
  ],
  [
    'a pilot has an empty digest',
    (_, id) =>
      db()
        .prepare("UPDATE provisional_records SET digest = '' WHERE id = ?")
        .run(id),
  ],
  [
    'a pilot has the wrong kind of mark',
    (_, id) =>
      db()
        .prepare("UPDATE provisional_records SET kind = 'force' WHERE id = ?")
        .run(id),
  ],
])(
  'keeps the opponent when %s before the force POST answered',
  async (_what, edit) => {
    skipPauses();
    const id = newEncounter();
    const sent = await sentDuring(
      () => generate(id),
      async (request, send) => {
        const response = await send();
        if (request !== 'POST /api/forces') return response;
        const { id: forceId } = (await response.json()) as { id: string };
        // The marker reads in id order. Checking the first pilot alone would miss this one.
        const [, pilotId] = forceWithPilots(forceId).pilotIds.sort();
        if (!pilotId) throw new Error('Missing second pilot');
        edit(forceId, pilotId);
        return jsonResponse({ error: 'Could not build force answer' }, 500);
      },
    );
    const old = opponent(id);
    expect(sent).toContain(`GET /api/forces/${old.forceId}`);
    expect(exists(old)).toEqual(KEPT);
    await generate(id);
    expect(opponent(id).forceId).not.toBe(old.forceId);
    expect(exists(old)).toEqual(KEPT);
  },
);

it.each([0, 2])(
  'reads the saved opponent when building the PUT answer fails after commit and %i reads fail',
  async (failures) => {
    skipPauses();
    const id = newEncounter();
    await generate(id);
    const old = opponent(id);
    const totals = counts();
    const service = getEncounterService();
    const read = service.getEncounter;
    let status: number | undefined;
    let reads = 0;
    const sent = await sentDuring(
      () => generate(id),
      async (request, send) => {
        if (request.startsWith('GET ') && ++reads <= failures)
          return jsonResponse({ error: 'Database busy' }, 500);
        if (!request.startsWith('PUT ')) return send();
        const failAnswer = jest
          .spyOn(service, 'getEncounter')
          .mockImplementation((key) => {
            const saved = read(key);
            if (
              !db().inTransaction &&
              saved?.opponentForce?.forceId !== old.forceId
            )
              throw new Error('Could not build the answer');
            return saved;
          });
        try {
          const response = await send();
          status = response.status;
          return response;
        } finally {
          failAnswer.mockRestore();
        }
      },
    );
    expect(status).toBe(500);
    expect(sent).toEqual([
      'POST /api/pilots',
      'POST /api/forces',
      `PUT /api/encounters/${id}/opponent-force`,
      ...Array(failures + 1).fill(`GET /api/encounters/${id}`),
    ]);
    expect(exists(old)).toEqual(CLEARED);
    expect(exists(opponent(id))).toEqual(KEPT);
    expect(counts()).toEqual(totals);
  },
);

it('keeps later edits when building the PUT answer fails and the player has chosen another opponent', async () => {
  skipPauses();
  const id = newEncounter();
  const chosen = otherForce();
  let edited: Opponent | undefined;
  const sent = await sentDuring(
    () => expect(generate(id)).rejects.toThrow('Could not build the answer'),
    async (request, send) => {
      if (!request.startsWith('PUT ')) return send();
      await send();
      edited = opponent(id);
      forces().updateForce(edited.forceId, { name: 'Mine now' });
      getEncounterService().setOpponentForce(id, chosen, {
        mapConfig: { radius: 12 },
      });
      return jsonResponse({ error: 'Could not build the answer' }, 500);
    },
  );
  expect(sent.slice(2)).toEqual([
    `PUT /api/encounters/${id}/opponent-force`,
    `GET /api/encounters/${id}`,
    'DELETE /api/forces',
  ]);
  expect(encounter(id)).toMatchObject({
    opponentForce: { forceId: chosen },
    mapConfig: { radius: 12 },
  });
  expect(edited && exists(edited)).toEqual(KEPT);
  expect(forces().getForceById(edited?.forceId ?? '')?.name).toBe('Mine now');
});

it('saves the opponent with one request for its pilots and one for its force', async () => {
  const id = newEncounter();
  const sent = await sentDuring(() => generate(id));
  expect(sent).toEqual([
    'POST /api/pilots',
    'POST /api/forces',
    `PUT /api/encounters/${id}/opponent-force`,
  ]);
  const { slots, pilotIds } = opponent(id);
  expect(
    slots
      .filter(({ unitId }) => unitId)
      .map(({ slot, unitId, position, pilotId }) => [
        slot,
        unitId,
        position,
        pilotId,
      ]),
  ).toEqual([
    [1, 'atlas-as7-d', 'lead', pilotIds[0]],
    [2, 'locust-lct-1v', 'member', pilotIds[1]],
  ]);
  expect(pilotIds.map((pilotId) => pilots().getById(pilotId))).toMatchObject(
    [0, 1].map((index) => ({
      name: `Generated ${index}`,
      affiliation: 'davion',
      skills: { gunnery: 4, piloting: 5 },
    })),
  );
});

it.each(['POST /api/pilots', 'POST /api/forces'])(
  'goes on when the answer to %s is lost, and once more leaves nothing double',
  async (lost) => {
    skipPauses();
    const id = newEncounter();
    const [forcesBefore, pilotsBefore] = counts();
    let cuts = 0;
    await sentDuring(
      () => generate(id),
      async (request, send) => {
        if (request === lost) await send();
        else if (cuts !== 1) return send();
        cuts += 1;
        throw new TypeError('Failed to fetch');
      },
    );
    expect(cuts).toBe(2);
    expect(exists(opponent(id))).toEqual(KEPT);
    expect(counts()).toEqual([forcesBefore + 1, pilotsBefore + 2]);
  },
);

it.each(['POST /api/pilots', 'POST /api/forces'])(
  'leaves nothing behind when %s never arrives, and works the next time',
  async (lost) => {
    skipPauses();
    const id = newEncounter();
    const before = counts();
    await expect(
      sentDuring(
        () => generate(id),
        (request, send) =>
          request === lost
            ? Promise.reject(new TypeError('Failed to fetch'))
            : send(),
      ),
    ).rejects.toThrow('The connection was lost before the change was stored');
    expect(counts()).toEqual(before);

    await generate(id);
    expect(exists(opponent(id))).toEqual(KEPT);
    expect(counts()).toEqual([before[0] + 1, before[1] + 2]);
  },
);

/** Waits for work that goes on after the scenario has failed. */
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

it.each<[string, string, boolean, boolean]>([
  ['the pilots wait', 'POST /api/pilots', true, true],
  ['the force waits', 'POST /api/forces', true, true],
  ['the encounter waits', 'PUT /api/encounters/', false, true],
])(
  'leaves nothing behind when the player leaves while %s for the server',
  async (_what, lost, works, leaves) => {
    skipPauses();
    const id = newEncounter();
    await generate(id);
    const old = opponent(id);
    const before = counts();
    const left = new AbortController();
    let silence = 0;
    const api = global.fetch;
    global.fetch = (async (input: string, init?: RequestInit) => {
      const request = `${init?.method ?? 'GET'} ${input}`;
      if (request.startsWith(lost)) {
        if (works) await api(input, init);
        silence = 6;
      }
      if (silence === 0) return api(input, init);
      silence -= 1;
      if (leaves) left.abort();
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;
    try {
      await expect(
        applyGeneratedScenario(encounter(id), SCENARIO, {
          onSilent: jest.fn(),
          left: left.signal,
        }),
      ).rejects.toThrow();
      // The server answers again later.
      await eventually(() => expect(counts()).toEqual(before));
    } finally {
      global.fetch = api;
    }
    expect(opponent(id).forceId).toBe(old.forceId);
    expect(exists(old)).toEqual(KEPT);

    await generate(id);
    expect(exists(opponent(id))).toEqual(KEPT);
    expect(counts()).toEqual(before);
  },
);

it.each<[string, (pilotId: string) => unknown]>([
  ['renamed', (id) => pilots().update(id, { name: 'Kai' })],
  [
    'put in another force',
    (id) => {
      const slot = forces().getForceById(otherForce())?.assignments[0];
      forces().updateAssignment(slot?.id ?? '', { pilotId: id });
    },
  ],
])(
  'keeps a pilot of an abandoned scenario whom the player has %s, and only them',
  async (_how, use) => {
    skipPauses();
    const id = newEncounter();
    const known = new Set(
      pilots()
        .list()
        .map((pilot) => pilot.id),
    );
    const left = new AbortController();
    let down = false;
    const api = global.fetch;
    global.fetch = (async (input: string, init?: RequestInit) => {
      if (input === '/api/forces' && init?.method === 'POST') {
        await api(input, init);
        down = true;
      }
      if (!down) return api(input, init);
      left.abort();
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;
    const made = () =>
      pilots()
        .list()
        .map((pilot) => pilot.id)
        .filter((pilotId) => !known.has(pilotId));
    try {
      await expect(
        applyGeneratedScenario(encounter(id), SCENARIO, {
          onSilent: jest.fn(),
          left: left.signal,
        }),
      ).rejects.toThrow();
      expect(made()).toHaveLength(2);
      const [mine] = made();
      use(mine);
      down = false;
      await eventually(() => expect(made()).toEqual([mine]));
    } finally {
      global.fetch = api;
    }
  },
);

it.each(['POST /api/pilots', 'POST /api/forces'])(
  'does not replace a newer opponent and map when %s answers after leaving',
  async (late) => {
    const id = newEncounter();
    const page = encounter(id);
    await generate(id);
    const newer = opponent(id);
    const before = counts();
    const left = new AbortController();
    const sent = await sentDuring(
      () =>
        expect(
          applyGeneratedScenario(page, SCENARIO, {
            onSilent: jest.fn(),
            left: left.signal,
          }),
        ).rejects.toThrow(),
      async (request, send) => {
        const response = await send();
        if (request === late) {
          left.abort();
          getEncounterService().updateEncounter(id, {
            mapConfig: { radius: 12 },
          });
        }
        return response;
      },
    );
    expect(sent).not.toContain(`PUT /api/encounters/${id}/opponent-force`);
    expect(opponent(id)).toEqual(newer);
    expect(encounter(id).mapConfig.radius).toBe(12);
    expect(counts()).toEqual(before);
  },
);

it.each([
  ['the player leaves', true],
  ['the server says that it has none', false],
])(
  'refuses a save that arrives after the clean-up when %s',
  async (_why, leaves) => {
    skipPauses();
    const id = newEncounter();
    getEncounterService().setOpponentForce(id, otherForce());
    const before = counts();
    const left = new AbortController();
    let late: (() => Promise<Response>) | undefined;
    await sentDuring(
      () =>
        expect(
          applyGeneratedScenario(encounter(id), SCENARIO, {
            onSilent: jest.fn(),
            left: left.signal,
          }),
        ).rejects.toThrow(),
      async (request, send, signal) => {
        if (!request.startsWith('PUT ')) return send();
        late = send;
        if (leaves) {
          left.abort();
          // A pending fetch still completes unless the page cancelled it.
          if (!signal?.aborted) return send();
        }
        throw new TypeError('Failed to fetch');
      },
    );
    expect(counts()).toEqual(before);
    // The player has chosen another opponent by then.
    const own = otherForce();
    getEncounterService().setOpponentForce(id, own);
    expect((await late?.())?.status).toBe(400);
    expect(opponent(id).forceId).toBe(own);
  },
);

it.each([
  ['a fresh page', true, false],
  ['a fresh page, over an earlier one', true, true],
  ['the page they left it on', false, true],
])(
  'keeps one opponent when the save worked, the player left, and they try again from %s',
  async (_from, fresh, earlier) => {
    skipPauses();
    const id = newEncounter();
    const before = counts();
    if (earlier) await generate(id);
    const page = encounter(id);
    const left = new AbortController();
    await sentDuring(
      () =>
        expect(
          applyGeneratedScenario(page, SCENARIO, {
            onSilent: jest.fn(),
            left: left.signal,
          }),
        ).rejects.toThrow(),
      async (request, send) => {
        if (request.startsWith('DELETE ')) return send();
        if (request.startsWith('PUT ')) {
          await send();
          left.abort();
        }
        if (!left.signal.aborted) return send();
        throw new TypeError('Failed to fetch');
      },
    );
    expect(exists(opponent(id))).toEqual(KEPT);
    expect(counts()).toEqual([before[0] + 1, before[1] + 2]);

    if (!fresh) {
      // Even a successful generation the old page has not seen is a newer
      // choice. Refresh the page before deciding to replace that opponent.
      const current = encounter(id);
      await expect(
        applyGeneratedScenario(page, SCENARIO, waiting()),
      ).rejects.toThrow('The opponent or map changed');
      expect(encounter(id)).toEqual(current);
      expect(counts()).toEqual([before[0] + 1, before[1] + 2]);
    }
    await generate(id);
    expect(exists(opponent(id))).toEqual(KEPT);
    expect(counts()).toEqual([before[0] + 1, before[1] + 2]);
  },
);

it('leaves nothing behind when the server refuses one pilot', async () => {
  const id = newEncounter();
  const before = counts();
  const { opFor } = SCENARIO;
  const [first, second] = opFor.units;
  const bad = { ...second, pilot: { ...second.pilot, gunnery: 99 } };
  const units = [first, bad];
  await expect(
    applyGeneratedScenario(
      encounter(id),
      {
        ...SCENARIO,
        opFor: { ...opFor, units },
      },
      waiting(),
    ),
  ).rejects.toThrow('Gunnery');
  expect(counts()).toEqual(before);
});

it.each([
  ['the save worked', true],
  ['the save never arrived', false],
])('keeps an opponent when the answer is lost and %s', async (_case, works) => {
  skipPauses();
  const id = newEncounter();
  await generate(id);
  const old = opponent(id);
  await sentDuring(
    async () => {
      if (works) await generate(id);
      else
        await expect(generate(id)).rejects.toThrow('The connection was lost');
    },
    async (request, send) => {
      if (!request.startsWith('PUT ')) return send();
      if (works) await send();
      throw new TypeError('Failed to fetch');
    },
  );
  expect(exists(opponent(id))).toEqual(KEPT);
  expect(opponent(id).forceId === old.forceId).toBe(!works);
});

it.each(['opponent', 'map', 'both'])(
  'refuses a delayed generated opponent after another window changes %s, even before cleanup',
  async (change) => {
    const id = newEncounter();
    await generate(id);
    const newer = otherForce();
    const before = counts();
    let current: ReturnType<typeof encounter> | undefined;
    let result: Response | undefined;
    await sentDuring(
      () => expect(generate(id)).rejects.toThrow('The opponent or map changed'),
      async (request, send) => {
        if (!request.startsWith('PUT ')) return send();
        const service = getEncounterService();
        if (change !== 'map')
          expect(service.setOpponentForce(id, newer).success).toBe(true);
        if (change !== 'opponent')
          expect(
            service.updateEncounter(id, { mapConfig: { radius: 12 } }).success,
          ).toBe(true);
        current = encounter(id);
        result = await send();
        return result;
      },
    );
    expect(current).toBeDefined();
    expect(encounter(id)).toEqual(current);
    expect(result?.status).toBe(400);
    expect(counts()).toEqual(before);
  },
);

it('keeps unrelated changes when accepting a generated opponent', async () => {
  const id = newEncounter();
  const before = counts();
  await sentDuring(
    () => generate(id),
    async (request, send) => {
      if (request.startsWith('PUT '))
        getEncounterService().updateEncounter(id, { name: 'A better name' });
      return send();
    },
  );
  expect(encounter(id).name).toBe('A better name');
  expect(exists(opponent(id))).toEqual(KEPT);
  expect(counts()).toEqual([before[0] + 1, before[1] + 2]);
});

it('refuses a late assignment after cleanup kept an edited force', async () => {
  const id = newEncounter();
  const before = encounter(id);
  let late: (() => Promise<Response>) | undefined;
  let edited = '';
  await sentDuring(
    () => expect(generate(id)).rejects.toThrow('Refused'),
    async (request, send) => {
      if (request === 'POST /api/forces') {
        const answer = await send();
        edited = (await answer.json()).id;
        forces().updateForce(edited, { name: 'Saved by hand' });
        return answer;
      }
      if (request.startsWith('PUT ')) {
        late = send;
        return jsonResponse({ error: 'Refused' }, 400);
      }
      return send();
    },
  );
  expect(forces().getForceById(edited)?.name).toBe('Saved by hand');
  expect((await late?.())?.status).toBe(400);
  expect(encounter(id)).toEqual(before);
  expect(forces().getForceById(edited)?.name).toBe('Saved by hand');
});

it.each(['POST /api/pilots', 'POST /api/forces'])(
  'preserves a newer opponent and map even when %s was delayed before reaching the server',
  async (late) => {
    const id = newEncounter();
    const totals = counts();
    let newer: Opponent | undefined;
    let started = false;
    await sentDuring(
      () => expect(generate(id)).rejects.toThrow('The opponent or map changed'),
      async (request, send) => {
        if (!started && request === late) {
          started = true;
          await applyGeneratedScenario(
            encounter(id),
            { ...SCENARIO, mapPreset: { ...SCENARIO.mapPreset, radius: 12 } },
            waiting(),
          );
          newer = opponent(id);
          expect(exists(newer)).toEqual(KEPT);
        }
        return send();
      },
    );
    expect(newer).toBeDefined();
    expect(opponent(id)).toEqual(newer);
    expect(exists(opponent(id))).toEqual(KEPT);
    expect(encounter(id).mapConfig.radius).toBe(12);
    expect(counts()).toEqual([totals[0] + 1, totals[1] + 2]);
  },
);

it.each([true, false])(
  'an older page cannot reclaim its opponent after another generation (prior force %s)',
  async (hadOpponent) => {
    const id = newEncounter();
    const replacesForceId = hadOpponent ? otherForce() : undefined;
    if (replacesForceId)
      getEncounterService().setOpponentForce(id, replacesForceId);
    const path = `/api/encounters/${id}`;
    const forceId = otherForce();
    const assigned = await fetch(path, {
      method: 'PATCH',
      body: JSON.stringify({
        opponentForceId: forceId,
        mapConfig: { radius: 8 },
      }),
    });
    expect(assigned.ok).toBe(true);
    const mark = () =>
      fetch(`${path}/opponent-force`, {
        method: 'PUT',
        body: JSON.stringify({ forceId, generated: { replacesForceId } }),
      });
    expect((await mark()).ok).toBe(true);
    await generate(id);
    const newer = opponent(id);
    const before = encounter(id);
    expect((await mark()).status).toBe(400);
    expect(encounter(id)).toEqual(before);
    expect(exists(newer)).toEqual(KEPT);
  },
);

it.each([
  ['a readable board, the same terrain', false, TerrainPreset.Clear],
  ['a readable board, another terrain', false, TerrainPreset.Urban],
  ['an unreadable board, the same terrain', true, TerrainPreset.Clear],
  ['an unreadable board, another terrain', true, TerrainPreset.Urban],
])('takes %s off the encounter', async (_what, unreadable, terrain) => {
  const id = newEncounter();
  const board = {
    name: 'Ridge',
    radius: 17,
    width: 35,
    height: 35,
    hexesOutside: 0,
    hexes: [],
    leftOut: [],
    simplified: [],
  };
  expect(
    getEncounterService().updateEncounter(id, {
      mapConfig: { terrain, board },
    }),
  ).toMatchObject({ success: true });
  if (unreadable)
    db()
      .prepare(
        "UPDATE encounters SET map_config_json=json_set(map_config_json,'$.board.later',1) WHERE id=?",
      )
      .run(id);
  expect(!!encounter(id).mapConfig.boardError).toBe(unreadable);

  await generate(id);

  const { mapConfig } = encounter(id);
  expect(mapConfig).toMatchObject({ radius: 8, terrain: TerrainPreset.Clear });
  expect(mapConfig).not.toHaveProperty('board');
  expect(mapConfig).not.toHaveProperty('boardError');
});
