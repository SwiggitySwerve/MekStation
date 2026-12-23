/**
 * Flaws, origin-only abilities and removal belong to pilot creation. The
 * server decides whether a pilot is still being created from its own records;
 * nothing in the request can open the window again.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';

import purchaseAbilityHandler from '@/pages/api/pilots/[id]/purchase-ability';
import pilotsHandler from '@/pages/api/pilots/index';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  getPilotRepository,
  resetPilotRepository,
  resetPilotService,
} from '@/services/pilots';
import { PilotType } from '@/types/pilot';

const FLAW = 'clan_pilot_training';
const FLAW_XP = 15;

async function call(
  method: 'POST' | 'DELETE',
  pilotId: string,
  body: Record<string, unknown>,
): Promise<{ status: number; error?: string }> {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method,
    query: { id: pilotId },
    body,
  });
  await purchaseAbilityHandler(req, res);
  const data = res._getJSONData() as { error?: string };
  return { status: res._getStatusCode(), error: data.error };
}

/** Create a pilot through the route the creation wizard uses. */
async function createThroughWizardRoute(): Promise<string> {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'POST',
    body: {
      mode: 'full',
      options: {
        identity: { name: 'Rookie' },
        type: PilotType.Persistent,
        skills: { gunnery: 4, piloting: 5 },
      },
    },
  });
  await pilotsHandler(req, res);
  return (res._getJSONData() as { id: string }).id;
}

const stored = (id: string) => {
  const pilot = getPilotRepository().getById(id)!;
  return {
    xp: pilot.career!.xp,
    abilities: pilot.abilities.map((ability) => ability.abilityId),
  };
};

function saveCampaignNaming(pilotId: string): void {
  const now = new Date().toISOString();
  getSQLiteService()
    .getDatabase()
    .prepare(
      `INSERT INTO campaigns (id, version, schema_version, name, faction_id, campaign_date, balance, saved_at, origin_device_id, payload)
       VALUES ('campaign-1', 1, 1, 'Co.', 'davion', ?, 0, ?, 'device-1', ?)`,
    )
    .run(
      now,
      now,
      JSON.stringify({
        body: { rosterProjection: { pilots: [{ pilotId }], units: [] } },
      }),
    );
}

/** Ways a pilot stops being a new pilot. */
const PAST_CREATION: readonly (readonly [string, (id: string) => unknown])[] = [
  [
    'flew a mission',
    (id) =>
      getPilotRepository().recordMission(id, {
        gameId: 'game-1',
        missionName: 'Raid',
        outcome: 'victory',
        xpEarned: 0,
        kills: 0,
      }),
  ],
  [
    'scored a kill',
    (id) =>
      getPilotRepository().recordKill(id, {
        targetId: 'unit-1',
        targetName: 'Locust',
        weaponUsed: 'Medium Laser',
        gameId: 'game-1',
      }),
  ],
  [
    'has a campaign battle on record',
    (id) =>
      getPilotRepository().update(id, {
        battleRecords: [
          {
            matchId: 'match-1',
            campaignId: 'campaign-1',
            contractId: null,
            scenarioId: null,
            appliedOn: '3025-06-01T00:00:00.000Z',
            kills: 0,
            damageDealt: 0,
            damageReceived: 0,
            survived: true,
            result: 'victory',
          },
        ],
      }),
  ],
  ['serves in a saved campaign', saveCampaignNaming],
];

describe('pilot creation window', () => {
  beforeEach(() => {
    resetSQLiteService();
    resetPilotRepository();
    resetPilotService();
    getSQLiteService({ path: ':memory:' }).initialize();
  });
  afterEach(() => resetSQLiteService());

  it.each(PAST_CREATION)(
    'refuses a flaw for a pilot who %s, whatever the browser says',
    async (_reason, age) => {
      const id = await createThroughWizardRoute();
      age(id);

      const answer = await call('POST', id, {
        spaId: FLAW,
        isCreationFlow: true,
      });

      expect(answer.status).toBe(400);
      expect(answer.error).toMatch(/at pilot creation/);
      expect(stored(id)).toEqual({ xp: 0, abilities: [] });
    },
  );

  it.each(PAST_CREATION)(
    'refuses to sell back an ability of a pilot who %s',
    async (_reason, age) => {
      const id = await createThroughWizardRoute();
      getPilotRepository().addAbility(
        id,
        'maneuvering_ace',
        undefined,
        undefined,
        20,
      );
      age(id);

      const answer = await call('DELETE', id, {
        spaId: 'maneuvering_ace',
        isCreationFlow: true,
      });

      expect(answer.status).toBe(400);
      expect(answer.error).toMatch(/after pilot creation/);
      expect(stored(id)).toEqual({ xp: 0, abilities: ['maneuvering_ace'] });
    },
  );

  it('lets a newly created pilot take a flaw, spend its XP and undo a pick', async () => {
    const id = await createThroughWizardRoute();
    getPilotRepository().addXp(id, 20);

    expect((await call('POST', id, { spaId: FLAW })).status).toBe(200);
    expect(stored(id)).toEqual({ xp: 20 + FLAW_XP, abilities: [FLAW] });
    expect((await call('POST', id, { spaId: 'maneuvering_ace' })).status).toBe(
      200,
    );
    expect(
      (await call('DELETE', id, { spaId: 'maneuvering_ace' })).status,
    ).toBe(200);
    expect(stored(id)).toEqual({ xp: 20 + FLAW_XP, abilities: [FLAW] });
  });

  it('still sells an ordinary ability to a pilot past creation', async () => {
    const id = await createThroughWizardRoute();
    saveCampaignNaming(id);
    getPilotRepository().addXp(id, 20);

    expect((await call('POST', id, { spaId: 'maneuvering_ace' })).status).toBe(
      200,
    );
    expect(stored(id)).toEqual({ xp: 0, abilities: ['maneuvering_ace'] });
  });
});

describe('abilities no battle can run yet', () => {
  beforeEach(() => {
    resetSQLiteService();
    resetPilotRepository();
    resetPilotService();
    getSQLiteService({ path: ':memory:' }).initialize();
  });
  afterEach(() => resetSQLiteService());

  it('refuses the sale, names the missing system and takes no XP', async () => {
    const id = await createThroughWizardRoute();
    getPilotRepository().addXp(id, 100);

    const answer = await call('POST', id, { spaId: 'golden_goose' });

    expect(answer.status).toBe(400);
    expect(answer.error).toBe(
      'Golden Goose cannot be taken yet: the game has no bombing.',
    );
    expect(stored(id)).toEqual({ xp: 100, abilities: [] });
  });

  it.each([
    ['golden_goose', /no bombing/],
    ['marksman', /removed from the game/],
  ])('refuses a new pilot created with %s', async (abilityId, reason) => {
    const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
      method: 'POST',
      body: {
        mode: 'full',
        options: {
          identity: { name: 'Rookie' },
          type: PilotType.Persistent,
          skills: { gunnery: 4, piloting: 5 },
          abilityIds: [abilityId],
        },
      },
    });
    await pilotsHandler(req, res);

    expect(res._getStatusCode()).toBe(400);
    expect((res._getJSONData() as { error: string }).error).toMatch(reason);
    expect(getPilotRepository().list()).toEqual([]);
  });

  it('no longer sells through the old abilityId body', async () => {
    const id = await createThroughWizardRoute();
    getPilotRepository().addXp(id, 100);

    const answer = await call('POST', id, { abilityId: 'marksman' });

    expect(answer.status).toBe(400);
    expect(stored(id)).toEqual({ xp: 100, abilities: [] });
  });

  it('lets an owner keep and remove one during creation', async () => {
    const id = await createThroughWizardRoute();
    getPilotRepository().addAbility(
      id,
      'golden_goose',
      undefined,
      undefined,
      20,
    );
    expect(stored(id).abilities).toEqual(['golden_goose']);

    expect((await call('DELETE', id, { spaId: 'golden_goose' })).status).toBe(
      200,
    );
    expect(stored(id)).toEqual({ xp: 20, abilities: [] });
  });
});

describe('what an ability costs', () => {
  beforeEach(() => {
    resetSQLiteService();
    resetPilotRepository();
    resetPilotService();
    getSQLiteService({ path: ':memory:' }).initialize();
  });
  afterEach(() => resetSQLiteService());

  it('charges 10 experience for each Edge trigger and refuses with less', async () => {
    const id = await createThroughWizardRoute();
    saveCampaignNaming(id);
    getPilotRepository().addXp(id, 19);

    expect(
      (await call('POST', id, { spaId: 'edge_when_headhit' })).status,
    ).toBe(200);
    const short = await call('POST', id, { spaId: 'edge_when_ko' });

    expect(short.status).toBe(400);
    expect(short.error).toBe('Insufficient XP. Need 10, have 9');
    expect(stored(id)).toEqual({ xp: 9, abilities: ['edge_when_headhit'] });
  });

  it.each(['vdni', 'artificial_pain_shunt', 'ei_implant'])(
    'does not give away %s after creation',
    async (spaId) => {
      const id = await createThroughWizardRoute();
      saveCampaignNaming(id);
      getPilotRepository().addXp(id, 100);

      const answer = await call('POST', id, { spaId });

      expect(answer.status).toBe(400);
      expect(answer.error).toMatch(/at pilot creation/);
      expect(stored(id)).toEqual({ xp: 100, abilities: [] });
    },
  );

  it('charges Edge during creation and gives back only what was recorded', async () => {
    const id = await createThroughWizardRoute();
    getPilotRepository().addXp(id, 10);
    await call('POST', id, { spaId: 'edge_when_headhit' });
    expect(stored(id).xp).toBe(0);
    await call('DELETE', id, { spaId: 'edge_when_headhit' });
    expect(stored(id)).toEqual({ xp: 10, abilities: [] });

    // Taken before Edge had a price: no cost was recorded.
    getPilotRepository().addAbility(id, 'edge_when_ko');
    expect((await call('DELETE', id, { spaId: 'edge_when_ko' })).status).toBe(
      200,
    );
    expect(stored(id)).toEqual({ xp: 10, abilities: [] });
  });
});
