/**
 * A trade that is saved with the campaign, when the answer to its save is lost
 * or the server refuses it: the stores, the save route and SQLite are the real
 * ones.
 */

import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { CAMPAIGN_STORE_PERSIST_NAME } from '@/lib/campaign/persistence/lifecycleStorage';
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
import {
  installCampaignPersistenceWiring,
  uninstallCampaignPersistenceWiring,
} from '@/stores/campaign/campaignPersistenceWiring';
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
import { getLatestStorageWriteReceipt } from '@/stores/utils/clientSafeStorage';
import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { Money } from '@/types/campaign/Money';
import { TransactionType } from '@/types/campaign/Transaction';
import { PilotType } from '@/types/pilot';

import { send } from './campaignRouteFetch.test-helpers';
import { skipPauses } from './storeApi.test-helpers';

const START = 5_000_000;
const PRICE = 2_000_000;
const persistence = () => useCampaignPersistenceStore.getState();
const live = () => campaignStore().getState().campaign!;
const originalFetch = global.fetch;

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
  uninstallCampaignPersistenceWiring();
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

/** Answers the nth save; `save` hands it to the server, `paid` counts its trades. */
function answerSaves(
  answer: (n: number, save: Save, paid: number) => Promise<Response>,
) {
  skipPauses();
  let n = 0;
  global.fetch = (async (url: string, init?: RequestInit) =>
    init?.method === 'PUT'
      ? answer(
          ++n,
          () => send(url, init),
          JSON.parse(String(init.body)).envelope.body.finances.transactions
            .length,
        )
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
  const forces = campaignStore().getState().getForcesStore()?.getState();
  return {
    paid: START - live().finances.balance.amount,
    units: useCampaignRosterStore.getState().units.map((one) => one.unitId),
    inForce: rootForce().unitIds,
    // None after a copy put aside comes back: the campaign holds its forces.
    inForceStore: forces?.getForce(live().rootForceId)!.unitIds,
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
  // The server refuses the trade, not a save without it.
  answerSaves(async (n, save, paid) =>
    n === 1 ? lost() : paid ? answer(403, refusal) : save(),
  );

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
  ['roster', CAMPAIGN_ROSTER_STORE_NAME],
  ['campaign', CAMPAIGN_STORE_PERSIST_NAME],
])(
  'takes a refused trade back whole when the %s copy no longer fits',
  async (_what, key) => {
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
    expect(getLatestStorageWriteReceipt(key)?.status).toBe('failed');
    if (key === CAMPAIGN_ROSTER_STORE_NAME) {
      const copy = JSON.parse(
        localStorage.getItem(CAMPAIGN_STORE_PERSIST_NAME)!,
      );
      expect(copy.state.rosterLag).toBe('server');
    }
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
  ['refused at once', 0, false, []],
  ['refused after a lost answer', 1, false, []],
  ['saved after a lost answer', 1, true, ['first']],
])(
  'starts no second trade while one waits that is %s',
  async (_what, losses, accepted, left) => {
    let second: ReturnType<typeof buy> | undefined;
    let most = 0;
    let during: unknown;
    answerSaves(async (n, save, paid) => {
      most = Math.max(most, paid);
      if (n === 1) {
        second = buy('second');
        during = held();
      }
      if (n <= losses) return lost();
      return accepted || !paid ? save() : answer(403, refusal);
    });

    expect((await buy('first')).committed).toBe(accepted);
    expect(await second).toEqual({
      committed: false,
      reason: 'Wait for the current trade to finish and try again.',
    });
    expect(during).toEqual(holding('first'));
    // No save ever carried both.
    expect(most).toBe(1);
    expect(held()).toEqual(holding(...left));
    expect(await serverBalance()).toBe(START - PRICE * left.length);

    global.fetch = send as typeof fetch;
    expect(await buy('second')).toEqual({ committed: true });
    expect(held()).toEqual(holding(...left, 'second'));
    expect(await serverBalance()).toBe(START - PRICE * (left.length + 1));
  },
);

/** What a later edit below changes. */
const editable = () => ({
  name: live().name,
  units: useCampaignRosterStore
    .getState()
    .units.map(({ readiness }) => readiness),
});

/** Another campaign on the server, with no roster or forces of its own. */
async function otherCampaign() {
  const other = createCampaign('Other', 'mercenary', { startingFunds: START });
  const created = await sendRecord(
    buildSerializedCampaign(other, 'other-device', 1),
    0,
  );
  expect(created.status).toBe(200);
  return other;
}

it.each<[string, string, boolean, (() => void) | undefined]>([
  ['stored', 'no edit', true, undefined],
  ['not stored', 'no edit', false, undefined],
  ...changes
    .slice(0, 2)
    .map(([what, change]): [string, string, boolean, () => void] => [
      'not stored',
      `a later ${what} edit`,
      false,
      change,
    ]),
])(
  'opens a campaign left during a trade whole: %s, %s',
  async (_what, _edit, stored, change) => {
    // As in the app: every change of the campaign arms the automatic save.
    installCampaignPersistenceWiring();
    const { id } = live();
    const other = await otherCampaign();
    const left = stored || change ? ['locust-1'] : [];
    const whole = (...ids: string[]) => ({
      ...holding(...ids),
      ...(change && { inForceStore: undefined }),
    });
    let edited: unknown;
    answerSaves(async (n, save) => {
      if (n > 1) return save();
      if (stored) await save();
      if (change) {
        change();
        // The roster has no bridge of its own: its actions mark the edit.
        persistence().markDirty();
      }
      edited = editable();
      await persistence().loadCampaign(other.id);
      return lost();
    });

    expect(await buy()).toEqual({
      committed: false,
      reason: expect.stringMatching(
        /^Check the trade in the campaign you left/,
      ),
    });

    expect(live()).toMatchObject({ id: other.id, name: 'Other' });
    expect(useCampaignRosterStore.getState().units).toHaveLength(0);
    expect(live().finances.balance.amount).toBe(START);

    // The server decides a trade alone. A later edit keeps the trade under it.
    expect(await persistence().loadCampaign(id)).toBe(true);
    expect(held()).toEqual(whole(...left));
    if (change) expect(editable()).toEqual(edited);
    expect(persistence().dirty).toBe(!!change);
    expect((await persistence().saveCampaign()).status).toBe('saved');
    expect(held()).toEqual(whole(...left));
    expect(await serverBalance()).toBe(START - PRICE * left.length);
    expect((await serverRecord(other.id)).body.finances.balance).toBe(START);

    // The player can go on: buying again charges once more, for one unit.
    expect(await buy('next')).toEqual({ committed: true });
    expect(held()).toEqual(whole(...left, 'next'));
    expect(await serverBalance()).toBe(START - PRICE * (left.length + 1));
  },
);
