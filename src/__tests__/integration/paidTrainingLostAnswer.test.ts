/**
 * A trade that is saved with the campaign, when the answer to its save is lost
 * or the server refuses it: the stores, the save route and SQLite are the real
 * ones.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks, type Body, type RequestMethod } from 'node-mocks-http';

import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { CAMPAIGN_STORE_PERSIST_NAME } from '@/lib/campaign/persistence/lifecycleStorage';
import campaignHandler from '@/pages/api/campaigns/[id]';
import { CAMPAIGN_ROSTER_STORE_NAME } from '@/services/persistence/browserStoreNames';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  getPilotRepository,
  resetPilotRepository,
  resetPilotService,
} from '@/services/pilots';
import { trainForMoney } from '@/stores/campaign/campaignTrainingActions';
import {
  __resetCampaignPersistenceCoordinationForTests,
  useCampaignPersistenceStore,
} from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { Money } from '@/types/campaign/Money';
import { TransactionType } from '@/types/campaign/Transaction';
import { PilotType } from '@/types/pilot';

import { skipPauses } from './storeApi.test-helpers';

const START = 5_000_000;
const PRICE = 2_000_000;
const persistence = () => useCampaignPersistenceStore.getState();
const live = () => campaignStore().getState().campaign!;
const originalFetch = global.fetch;

async function send(url: string, init?: RequestInit): Promise<Response> {
  const [, id] = /^\/api\/campaigns\/([^/]+)$/.exec(url) ?? [];
  if (!id)
    return { ok: false, status: 404, json: async () => ({}) } as Response;
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: (init?.method ?? 'GET') as RequestMethod,
    query: { id: decodeURIComponent(id) },
    headers: Object.fromEntries(new Headers(init?.headers)),
    body: init?.body ? (JSON.parse(String(init.body)) as Body) : undefined,
  });
  await campaignHandler(req, res);
  const status = res._getStatusCode();
  const body = res._getJSONData() as unknown;
  return { ok: status < 300, status, json: async () => body } as Response;
}

let pilotId: string;
const pilot = () => getPilotRepository().getById(pilotId)!;

beforeEach(async () => {
  resetSQLiteService();
  resetPilotRepository();
  resetPilotService();
  resetCampaignStore();
  __resetCampaignPersistenceCoordinationForTests();
  persistence().reset();
  useCampaignRosterStore.getState().reset();
  getSQLiteService({ path: ':memory:' }).initialize();
  global.fetch = send as typeof fetch;
  pilotId = getPilotRepository().create({
    identity: { name: 'Mara Voss' },
    type: PilotType.Persistent,
    skills: { gunnery: 4, piloting: 5 },
    startingXp: 1000,
  }).id!;
  const id = campaignStore().getState().createCampaign('Training', 'mercenary');
  useCampaignRosterStore.getState().initRoster(id);
  persistence().initializeCreatedCampaign(id);
  campaignStore()
    .getState()
    .updateCampaign({
      finances: { transactions: [], balance: new Money(START) },
      options: { ...live().options, trainingCostsMoney: true },
    });
  expect((await persistence().saveCampaign()).status).toBe('saved');
});

afterEach(() => {
  jest.restoreAllMocks();
  persistence().reset();
  resetCampaignStore();
  resetSQLiteService();
  global.fetch = originalFetch;
});

it.each([
  ['was stored', true],
  ['never arrived', false],
])('takes one price for one step when the save %s', async (_what, stored) => {
  skipPauses();
  let cuts = 2;
  global.fetch = (async (url: string, init?: RequestInit) => {
    if (cuts === 0) return send(url, init);
    if (cuts-- === 2 && stored) await send(url, init);
    throw new TypeError('Failed to fetch');
  }) as typeof fetch;

  expect(await trainForMoney(pilot(), 'gunnery')).toEqual({ applied: true });

  expect(pilot().skills.gunnery).toBe(3);
  expect(live().finances.balance.amount).toBe(START - PRICE);
  expect(live().finances.transactions).toHaveLength(1);
  // The page and the server agree, so the campaign can still be saved.
  const xp = pilot().career?.xp;
  expect(xp).toBeLessThan(1000);
  expect((await persistence().saveCampaign()).status).toBe('saved');
  expect(pilot()).toMatchObject({ skills: { gunnery: 3 }, career: { xp } });
});

it('writes down the second trade in the save that trains the first', async () => {
  useCampaignRosterStore.setState({
    pilots: [
      {
        pilotId,
        pilotName: 'Mara Voss',
        status: CampaignPilotStatus.Active,
        wounds: 0,
        recoveryTime: 0,
        xp: 0,
        campaignXpEarned: 0,
        campaignKills: 0,
        campaignMissions: 0,
        hireDate: new Date('3025-01-01'),
        rankIndex: 0,
        primaryRole: CampaignPersonnelRole.PILOT,
        trades: [CampaignPersonnelRole.VEHICLE_DRIVER],
      },
    ],
  });
  campaignStore()
    .getState()
    .updateCampaign({ options: { ...live().options, useTradeSkills: true } });

  expect(await trainForMoney(pilot(), 'gunnery')).toEqual({ applied: true });

  expect(pilot().skills.gunnery).toBe(3);
  const { body } = (await serverRecord()) as unknown as {
    body: { rosterProjection: { pilots: { tradeSkills?: object }[] } };
  };
  expect(body.rosterProjection.pilots[0]?.tradeSkills).toEqual({
    'Gunnery/Vehicle': 4,
  });
});

it('gives the money back when the server refuses the step', async () => {
  getPilotRepository().update(pilotId, { skills: { gunnery: 3, piloting: 5 } });
  const known = { ...pilot(), skills: { gunnery: 4, piloting: 5 } };

  expect((await trainForMoney(known, 'gunnery')).applied).toBe(false);
  expect(live().finances.balance.amount).toBe(START);
  expect(pilot().skills.gunnery).toBe(3);
});

type Save = () => Promise<Response>;

/** Answers the nth save; `save` hands it to the server. */
function answerSaves(answer: (n: number, save: Save) => Promise<Response>) {
  skipPauses();
  let n = 0;
  global.fetch = (async (url: string, init?: RequestInit) =>
    init?.method === 'PUT'
      ? answer(++n, () => send(url, init))
      : send(url, init)) as typeof fetch;
}

function lost(): never {
  throw new TypeError('Failed to fetch');
}

const refusal = {
  kind: 'refused',
  code: 'HOST_SESSION_REQUIRED',
  error: 'Not allowed.',
  reason: 'no',
};

const answer = async (status: number, body: unknown = {}) =>
  ({ ok: false, status, json: async () => body }) as Response;

async function serverRecord(id = live().id) {
  const response = await send(`/api/campaigns/${id}`);
  return (await response.json()) as {
    campaignId: string;
    version: number;
    body: { name: string; finances: { balance: unknown } };
  };
}

const sendRecord = (
  envelope: { campaignId: string; body: unknown },
  baseVersion: number,
) =>
  send(`/api/campaigns/${envelope.campaignId}`, {
    method: 'PUT',
    body: JSON.stringify({ envelope, baseVersion }),
  });

const serverBalance = async () =>
  Number((await serverRecord()).body.finances.balance);

const rootForce = () => live().forces.get(live().rootForceId)!;

/** Buys a unit that joins the root force. */
function buy(unitId = 'locust-1') {
  const campaign = live();
  const root = rootForce();
  const { transactions, balance } = campaign.finances;
  return campaignStore()
    .getState()
    .commitRosterEnrollment(
      campaign,
      {
        unitId,
        unitName: 'Locust',
        unitRef: 'locust-lct-1v',
        chassisVariant: 'LCT-1V',
        readiness: 'Ready',
      },
      {
        forces: new Map(campaign.forces).set(root.id, {
          ...root,
          unitIds: [...root.unitIds, unitId],
        }),
        finances: {
          transactions: [
            ...transactions,
            {
              id: unitId,
              type: TransactionType.Expense,
              amount: new Money(PRICE),
              date: campaign.currentDate,
              description: 'Locust',
            },
          ],
          balance: new Money(balance.amount - PRICE),
        },
      },
    );
}

/** What the page holds of its purchases, in each store they are written to. */
function held() {
  const forces = campaignStore().getState().getForcesStore()!.getState();
  return {
    paid: START - live().finances.balance.amount,
    units: useCampaignRosterStore.getState().units.map((one) => one.unitId),
    inForce: rootForce().unitIds,
    inForceStore: forces.getForce(live().rootForceId)!.unitIds,
  };
}

const holding = (...ids: string[]) => ({
  paid: PRICE * ids.length,
  units: ids,
  inForce: ids,
  inForceStore: ids,
});

it.each([500, 503, 408, 429])(
  'asks on when %i follows a save whose answer was lost',
  async (status) => {
    answerSaves(async (n, save) => {
      if (n === 1) {
        await save();
        lost();
      }
      // The automatic retry of the save uses up one of these.
      return n <= 3 ? answer(status) : save();
    });

    expect(await trainForMoney(pilot(), 'gunnery')).toEqual({ applied: true });

    expect(pilot().skills.gunnery).toBe(3);
    expect(live().finances.balance.amount).toBe(START - PRICE);
    expect(await serverBalance()).toBe(START - PRICE);
    expect((await persistence().saveCampaign()).status).toBe('saved');
  },
);

it('asks on when a load started during the save whose answer was lost', async () => {
  answerSaves(async (n, save) => {
    const response = await save();
    if (n > 1) return response;
    void persistence().loadCampaign(live().id);
    return lost();
  });

  expect(await trainForMoney(pilot(), 'gunnery')).toEqual({ applied: true });

  expect(live().finances.balance.amount).toBe(START - PRICE);
  expect(await serverBalance()).toBe(START - PRICE);
  expect((await persistence().saveCampaign()).status).toBe('saved');
});

it('keeps a trade the server has when another window saved after it', async () => {
  answerSaves(async (n, save) => {
    if (n > 1) return save();
    await save();
    const record = await serverRecord();
    const body = { ...record.body, name: 'Other Window' };
    await sendRecord({ ...record, body }, record.version);
    return lost();
  });

  const result = await buy();

  expect(held()).toEqual(holding('locust-1'));
  expect(result).toEqual({
    committed: false,
    reason: expect.stringContaining('may already have stored it'),
  });
  expect(await serverBalance()).toBe(START - PRICE);
  expect(await persistence().resolveConflictTakeServer()).toBe(true);
  expect(live().name).toBe('Other Window');
  expect(held()).toMatchObject({ paid: PRICE, units: ['locust-1'] });
});

it('takes a refused trade back whole when nothing changed since', async () => {
  answerSaves(async (n) => (n === 1 ? lost() : answer(403, refusal)));

  const result = await buy();

  expect(held()).toEqual(holding());
  expect(result).toEqual({ committed: false, reason: 'Not allowed.' });
  expect(await serverBalance()).toBe(START);
});

it('keeps a refused trade whole when the server has stored it before', async () => {
  answerSaves(async (n, save) => {
    if (n > 1) return answer(403, refusal);
    await save();
    return lost();
  });

  const result = await buy();

  expect(held()).toEqual(holding('locust-1'));
  expect(result).toEqual({
    committed: false,
    reason: expect.stringContaining('may already have stored it'),
  });
  expect(await serverBalance()).toBe(START - PRICE);
});

it.each([
  ['roster', CAMPAIGN_ROSTER_STORE_NAME, '"rosterLag":"page"'],
  ['campaign', CAMPAIGN_STORE_PERSIST_NAME, ''],
])(
  'takes a refused trade back whole when the %s copy no longer fits',
  async (_what, key, said) => {
    const { setItem } = Storage.prototype;
    answerSaves(async () => {
      jest
        .spyOn(Storage.prototype, 'setItem')
        .mockImplementation(function (this: Storage, name, value) {
          if (name === key)
            throw new DOMException('exceeded the quota', 'QuotaExceededError');
          setItem.call(this, name, value);
        });
      return answer(403, refusal);
    });

    const result = await buy();

    expect(held()).toEqual(holding());
    expect(result).toEqual({ committed: false, reason: 'Not allowed.' });
    // The stored campaign notes that the roster copy beside it is behind.
    expect(localStorage.getItem(CAMPAIGN_STORE_PERSIST_NAME)).toContain(said);
  },
);

const changes: [string, () => void][] = [
  [
    'campaign',
    () => campaignStore().getState().updateCampaign({ name: 'Renamed' }),
  ],
  [
    'roster',
    () => {
      const { units, replaceUnitsForCampaign } =
        useCampaignRosterStore.getState();
      replaceUnitsForCampaign(
        live().id,
        units.map((unit) => ({ ...unit, readiness: 'Damaged' })),
      );
    },
  ],
  [
    'forces',
    () =>
      campaignStore()
        .getState()
        .getForcesStore()!
        .getState()
        .updateForce(live().rootForceId, { name: 'Renamed' }),
  ],
];

describe.each([
  ['at once', 1],
  ['after a lost answer', 2],
])('a trade refused %s', (_when, refusedAt) => {
  it.each(changes)(
    'stays whole when the %s changed since',
    async (_what, change) => {
      answerSaves(async (n) => {
        if (n === refusedAt) change();
        return n < refusedAt ? lost() : answer(403, refusal);
      });

      const result = await buy();

      expect(held()).toEqual(holding('locust-1'));
      expect(result).toEqual({
        committed: false,
        reason: expect.stringMatching(/^Not allowed\. .*not saved/),
      });
      expect(persistence().dirty).toBe(true);
    },
  );
});

it.each([
  ['the second is refused first', 1, []],
  ['the first is refused first', 2, ['first']],
])('keeps two trades whole when %s', async (_what, losses, left) => {
  let second: ReturnType<typeof buy> | undefined;
  answerSaves(async (n) => {
    // The second trade starts while the first waits for its answer.
    if (n === 1) second = buy('second');
    return n <= losses ? lost() : answer(403, refusal);
  });

  expect((await buy('first')).committed).toBe(false);
  expect((await second)?.committed).toBe(false);

  expect(held()).toEqual(holding(...left));
  expect(await serverBalance()).toBe(START);
});

it('keeps the whole trade for later when another campaign is opened', async () => {
  const { id } = live();
  const forces = campaignStore().getState().getForcesStore()!;
  // An independent campaign cannot inherit this campaign's roster or forces.
  const other = createCampaign('Other', 'mercenary', { startingFunds: START });
  const created = await sendRecord(
    buildSerializedCampaign(other, 'other-device', 1),
    0,
  );
  expect(created.status).toBe(200);
  answerSaves(async (n, save) => {
    if (n > 1) return save();
    await persistence().loadCampaign(other.id);
    return lost();
  });

  expect(await buy()).toEqual({
    committed: false,
    reason: expect.stringContaining('not saved'),
  });

  expect(live().id).toBe(other.id);
  expect(live().name).toBe('Other');
  expect(useCampaignRosterStore.getState().units).toHaveLength(0);
  expect(live().finances.balance.amount).toBe(START);
  expect(forces.getState().getRootForce()!.unitIds).toEqual(['locust-1']);

  expect(await persistence().loadCampaign(id)).toBe(true);
  expect(live().finances.balance.amount).toBe(START - PRICE);
  expect(useCampaignRosterStore.getState().units).toHaveLength(1);
  expect(rootForce().unitIds).toEqual(['locust-1']);
  expect((await persistence().saveCampaign()).status).toBe('saved');
  expect(await serverBalance()).toBe(START - PRICE);
  expect((await serverRecord(other.id)).body.finances.balance).toBe(START);
});
