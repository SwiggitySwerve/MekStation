/**
 * The game master seats a pilot or names a doctor or commander, and a co-op
 * command moves the saved campaign before the host saves. The page, its stores,
 * its connection and the server's session are real; the wire and the row of the
 * campaign, which a command rewrites as `rewriteCampaignRecordAfterCommand`
 * does, are fakes.
 */

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';

import type { IForce } from '@/types/campaign/Force';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type { IServerMessage } from '@/types/multiplayer/Protocol';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { mockCampaignSocket } from '@/components/campaign/coop/__tests__/coopSurfaceSocket.test-helpers';
import { CampaignCoopRouteSurfaceConnected } from '@/components/campaign/coop/CampaignCoopRouteSurfaceConnected';
import { CrewAssignmentPanel } from '@/components/campaign/personnel/CrewAssignmentPanel';
import { toast } from '@/components/shared/Toast';
import { sourceCampaignAuthority } from '@/lib/campaign/authority/campaignAuthority';
import { _resetCampaignSyncTransportsForTest } from '@/lib/campaign/coop/campaignSyncTransport';
import {
  rememberHostedCoopMatch,
  storeCoopCampaignToken,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { sendCoopGmIntervention } from '@/lib/campaign/coop/coopGmIntervention';
import { useCampaignHostConnection } from '@/lib/campaign/hooks/useHostConnection';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { STANDARD_50_TON_CONFIGURATION } from '@/lib/campaign/refit/__tests__/standardConfiguration.test-helpers';
import { InMemoryCampaignEventStore } from '@/lib/campaign/sync/InMemoryCampaignEventStore';
import {
  MockWireSocket,
  quietLogger,
  registryForHost,
} from '@/lib/multiplayer/server/__tests__/campaignGrantChannel.test-helpers';
import { bindCampaignSyncConnection } from '@/lib/multiplayer/server/bindCampaignSyncConnection';
import { CampaignMatchHost } from '@/lib/multiplayer/server/CampaignMatchHost';
import { buyImplant } from '@/stores/campaign/campaignImplantActions';
import {
  installCampaignPersistenceWiring,
  uninstallCampaignPersistenceWiring,
} from '@/stores/campaign/campaignPersistenceWiring';
import {
  chooseDoctor,
  nameCommander,
} from '@/stores/campaign/campaignPersonnelActions';
import { snapshotCampaignRoster } from '@/stores/campaign/campaignRosterStore.helpers';
import { beginTradeConfirmation } from '@/stores/campaign/campaignTradeConfirmation';
import {
  __resetCampaignPersistenceCoordinationForTests,
  useCampaignPersistenceStore,
} from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import { ForceRole, FormationLevel } from '@/types/campaign/enums';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';
import { RefitClass, type IRefitOrder } from '@/types/campaign/Refit';
import { encodeTokenForWire } from '@/types/multiplayer/Player';

// The page's own runtime session is not the server these cases talk to.
jest.mock('@/lib/campaign/coop/coopRuntimeSession', () => ({
  ...jest.requireActual('@/lib/campaign/coop/coopRuntimeSession'),
  openCoopRuntimeSession: jest.fn().mockResolvedValue(null),
  subscribeCoopPendingProposals: jest.fn(() => () => undefined),
}));
jest.mock('@/components/shared/Toast', () => ({
  ...jest.requireActual('@/components/shared/Toast'),
  toast: jest.fn(),
}));

const MATCH_ID = 'match-roster-edits';
const ROOM_CODE = 'ABC234';
const CAMPAIGN_ID = 'campaign-roster-edits';
const HOST_ID = 'pid_host';
const START_BALANCE = 5_000_000;
const ITEM_URL = `/api/campaigns/${CAMPAIGN_ID}`;
const realWebSocket = globalThis.WebSocket;
const realFetch = globalThis.fetch;

let host: CampaignMatchHost;
let row: SerializedCampaign;
/** The status of each save the page sent. */
let saves: number[];
/** How the server answers a read, given the row as it was when asked. */
let answer: (read: () => Response) => Promise<Response>;
let servers: MockWireSocket[];
let beat: () => void;
let intents: number;
/** Whether each command also rewrites the saved row. */
let rowFollowsLog: boolean;

const roster = () => useCampaignRosterStore.getState();
const persistence = () => useCampaignPersistenceStore.getState();
const campaign = () => useCampaignStore().getState().campaign!;
const balance = () => campaign().finances.balance.amount;
const seat = () => roster().units[0]?.pilotId;
const savedSeat = () => row.body.rosterProjection?.units[0]?.pilotId;
const person = (id: string) =>
  roster().pilots.find(({ pilotId }) => pilotId === id)!;
const notices = (): string[] =>
  (toast as jest.Mock).mock.calls.map(([{ message }]) => message);
const told = () => notices().length;
const CAMPAIGN_REPLACED = expect.stringMatching(/newer than your unsaved/);
const ROSTER_REPLACED = expect.stringMatching(/your unsaved roster changes/);

async function pass(ms = 0): Promise<void> {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

const json = (body: unknown, status = 200) =>
  ({
    ok: status < 400,
    status,
    headers: new Headers(),
    json: async () => JSON.parse(JSON.stringify(body)),
  }) as Response;

async function campaignsRow(url: string, init?: RequestInit) {
  if (url !== ITEM_URL) return json({ error: 'not found' }, 404);
  if (init?.method !== 'PUT') {
    const read = row;
    return answer(() => json(read));
  }
  const sent = JSON.parse(String(init.body)) as {
    readonly envelope: SerializedCampaign;
    readonly baseVersion: number;
  };
  const isCurrent = sent.baseVersion === row.version;
  saves.push(isCurrent ? 200 : 409);
  if (!isCurrent)
    return json(
      {
        kind: 'conflict',
        reason: 'base-state-unavailable',
        recoveryAction: 'resync-to-active-head',
        conflictingFields: [],
        currentVersion: row.version,
        current: row,
      },
      409,
    );
  row = { ...row, version: row.version + 1, body: sent.envelope.body };
  return json(row);
}

/** What another window saves, or a command changes, in the roster of the row. */
function rowRoster(
  change: (
    roster: NonNullable<SerializedCampaign['body']['rosterProjection']>,
  ) => object,
): void {
  const saved = row.body.rosterProjection!;
  row = {
    ...row,
    body: { ...row.body, rosterProjection: { ...saved, ...change(saved) } },
  };
}

/** A guest's purchase, which the host's server commits. */
async function spend(): Promise<void> {
  await act(async () => {
    const result = await host.applyHostIntent({
      kind: 'SpendFunds',
      campaignId: CAMPAIGN_ID,
      intentId: `spend-${(intents += 1)}`,
      payload: { amount: 1_000, reason: 'Ammo' },
    });
    if (!result.ok) throw new Error(result.reason);
  });
  await pass();
}

/** Holds the answer of the next read alone until the returned function gives it. */
function holdRead(): (isAnswered?: boolean) => Promise<void> {
  let give: ((isAnswered: boolean) => void) | undefined;
  answer = (read) => {
    answer = async (next) => next();
    return new Promise((resolve, reject) => {
      give = (isAnswered) =>
        isAnswered ? resolve(read()) : reject(new Error('offline'));
    });
  };
  return async (isAnswered = true) => {
    expect(give).toBeDefined();
    await act(async () => give?.(isAnswered));
    await pass();
  };
}

/** Holds the next such request, until it is answered or fails. */
function holdRequest(
  method: string,
  path: string,
): (isAnswered?: boolean) => Promise<void> {
  let give: ((isAnswered: boolean) => void) | undefined;
  globalThis.fetch = ((url: string, init?: RequestInit) => {
    if ((init?.method ?? 'GET') !== method || !url.startsWith(path))
      return campaignsRow(url, init);
    globalThis.fetch = campaignsRow as typeof fetch;
    return new Promise((resolve, reject) => {
      give = (isAnswered) =>
        isAnswered
          ? resolve(campaignsRow(url, init))
          : reject(new TypeError('Failed to fetch'));
    });
  }) as typeof fetch;
  return async (isAnswered = true) => {
    expect(give).toBeDefined();
    await act(async () => give?.(isAnswered));
    await pass(50);
  };
}

/** A refit of the roster's Atlas that the next day finishes. */
const ATLAS_REFIT: IRefitOrder = {
  id: 'refit-1',
  unitId: 'one',
  targetConfiguration: STANDARD_50_TON_CONFIGURATION,
  targetDesign: {
    unitRef: 'custom-atlas',
    sourceVersion: 1,
    chassis: 'Atlas',
    variant: 'Refit',
    limits: {
      unitId: 'one',
      maxArmorPerLocation: { left_arm: 30 },
      maxStructurePerLocation: { left_arm: 17 },
      maxAmmoPerBin: {},
    },
  },
  refitClass: RefitClass.VariantUpgrade,
  estimatedCost: 1,
  estimatedHours: 1,
  hoursCompleted: 0,
  status: 'in-progress',
  createdAt: '3025-01-01T00:00:00.000Z',
};

/** The clock runs until its save is answered. */
async function startDay(withoutPilotRecords = true): Promise<void> {
  await act(async () => {
    void useCampaignStore().getState().advanceDay(withoutPilotRecords);
  });
  await pass(50);
}

const assign = () => fireEvent.click(screen.getByTestId('assign-button-one'));

async function save(): Promise<void> {
  await act(async () => {
    await useCampaignStore().getState().saveCampaign();
  });
  await pass();
}

const newPilot = (pilotId: string, primaryRole: CampaignPersonnelRole) => ({
  pilotId,
  pilotName: pilotId,
  status: CampaignPilotStatus.Active,
  wounds: 0,
  recoveryTime: 0,
  xp: 0,
  campaignXpEarned: 0,
  campaignKills: 0,
  campaignMissions: 0,
  hireDate: new Date('3025-01-01T00:00:00Z'),
  primaryRole,
  rankIndex: 0,
});

function OtherPage(): null {
  useCampaignHostConnection(campaign());
  return null;
}

async function openPage(hasCoopBox = true): Promise<void> {
  render(
    <>
      <CrewAssignmentPanel pilotId="ann" />
      {hasCoopBox ? (
        <CampaignCoopRouteSurfaceConnected
          campaign={campaign()}
          routeId="dashboard"
        />
      ) : (
        <OtherPage />
      )}
    </>,
  );
  await pass();
}

beforeEach(async () => {
  // A real one: what a read replaced goes back before anything else runs.
  jest.useFakeTimers({ doNotFake: ['queueMicrotask'] });
  (toast as jest.Mock).mockClear();
  window.localStorage.clear();
  window.sessionStorage.clear();
  __resetCampaignPersistenceCoordinationForTests();
  resetCampaignStore();
  persistence().reset();
  servers = [];
  saves = [];
  intents = 0;
  rowFollowsLog = true;
  answer = async (read) => read();

  roster().reset();
  roster().initRoster(CAMPAIGN_ID);
  roster().addPilot(newPilot('ann', CampaignPersonnelRole.PILOT));
  roster().addPilot(newPilot('doc', CampaignPersonnelRole.DOCTOR));
  roster().addUnit({
    unitId: 'one',
    unitRef: 'atlas-as7-d',
    unitName: 'Atlas',
    chassisVariant: 'AS7-D',
    readiness: 'Ready',
  });
  row = JSON.parse(
    JSON.stringify(
      buildSerializedCampaign(
        {
          ...createCampaign('GM Campaign', 'mercenary', {
            startingFunds: START_BALANCE,
          }),
          id: CAMPAIGN_ID,
          coopSession: createHostCoopSession(ROOM_CODE, MATCH_ID),
        },
        'server',
        1,
        snapshotCampaignRoster(CAMPAIGN_ID, roster()),
        { instanceId: 'server', authority: sourceCampaignAuthority() },
      ),
    ),
  ) as SerializedCampaign;
  roster().reset();
  globalThis.fetch = campaignsRow as typeof fetch;

  host = new CampaignMatchHost({
    campaignId: CAMPAIGN_ID,
    hostPlayerId: HOST_ID,
    eventStore: new InMemoryCampaignEventStore(),
    // Its saved row follows the log, as that of every new campaign does.
    isJournalNative: () => rowFollowsLog,
    initialState: {
      ...createEmptyCampaignState(CAMPAIGN_ID),
      balance: START_BALANCE,
    },
  });
  host.subscribe(() => {
    if (!rowFollowsLog) return;
    const finances = { ...row.body.finances, balance: host.getState().balance };
    row = {
      ...row,
      version: row.version + 1,
      body: { ...row.body, finances },
    };
  });
  const registry = registryForHost(host, MATCH_ID);
  await registry.get(MATCH_ID)!.syncSession.open(ROOM_CODE);
  Object.defineProperty(globalThis, 'WebSocket', {
    configurable: true,
    writable: true,
    value: function Socket() {
      const client = mockCampaignSocket();
      const server = new MockWireSocket();
      servers.push(server);
      const send = server.send.bind(server);
      // Only the heartbeats of the test: they decide when a read is repeated.
      server.send = (data) => {
        send(data);
        const message = JSON.parse(data) as IServerMessage;
        if (message.kind !== 'Heartbeat') client.inject(message);
      };
      beat = () =>
        client.inject({
          kind: 'Heartbeat',
          matchId: MATCH_ID,
          ts: '3025-01-01T00:00:00.000Z',
        });
      client.send = (data) => server.inbound(data);
      client.close = () => server.close();
      void bindCampaignSyncConnection({
        socket: server,
        registry,
        matchId: MATCH_ID,
        verifiedPlayerId: HOST_ID,
        grantChannel: null,
        logger: quietLogger,
      }).then(() => client.onopen?.({}));
      return client;
    },
  });
  rememberHostedCoopMatch(MATCH_ID, HOST_ID);
  storeCoopCampaignToken({
    matchId: MATCH_ID,
    playerId: HOST_ID,
    wireToken: encodeTokenForWire({
      playerId: HOST_ID,
      issuedAt: '2026-01-01T00:00:00.000Z',
      expiresAt: '2999-01-01T00:00:00.000Z',
      publicKey: 'key',
      signature: 'signature',
    }),
    displayName: 'GM',
  });
  await persistence().loadCampaign(CAMPAIGN_ID);
  installCampaignPersistenceWiring();
});

afterEach(() => {
  cleanup();
  uninstallCampaignPersistenceWiring();
  _resetCampaignSyncTransportsForTest();
  servers.forEach((server) => server.close());
  host.close();
  __resetCampaignPersistenceCoordinationForTests();
  persistence().reset();
  roster().reset();
  resetCampaignStore();
  usePilotStore.setState({ pilots: [] });
  globalThis.fetch = realFetch;
  globalThis.WebSocket = realWebSocket;
  jest.useRealTimers();
});

/** The change is on the page and unsaved, and the next save sends it. */
async function expectKept(money: number): Promise<void> {
  expect({
    seat: seat(),
    balance: balance(),
    dirty: persistence().dirty,
  }).toEqual({ seat: 'ann', balance: money, dirty: true });
  await save();
  expect({ seat: savedSeat(), balance: row.body.finances.balance }).toEqual({
    seat: 'ann',
    balance: money,
  });
  expect({ saves, told: told() }).toEqual({ saves: [200], told: 0 });
}

/** Open the two saved stores again without keeping the old connection. */
async function reloadPage(): Promise<void> {
  cleanup();
  uninstallCampaignPersistenceWiring();
  _resetCampaignSyncTransportsForTest();
  const restore = [localStorage, sessionStorage].map((storage) => {
    const saved = Object.entries<string>({ ...storage });
    return () => {
      storage.clear();
      for (const [key, value] of saved) storage.setItem(key, value);
    };
  });
  __resetCampaignPersistenceCoordinationForTests();
  persistence().reset();
  resetCampaignStore();
  roster().reset();
  restore.forEach((read) => read());
  await useCampaignRosterStore.persist.rehydrate();
  await persistence().loadCampaign(CAMPAIGN_ID);
  installCampaignPersistenceWiring();
  await pass();
  await openPage();
}

describe('a roster change the host has not saved', () => {
  it.each(['before', 'after'])(
    'made %s a reload survives a guest purchase on a campaign with no battle audit',
    async (when) => {
      expect(row.body.dailyBattleAudit).toBeUndefined();
      await openPage();
      if (when === 'before') assign();
      await reloadPage();
      expect(persistence().dirty).toBe(when === 'before');
      if (when === 'after') assign();
      expect(seat()).toBe('ann');
      await spend();
      await expectKept(4_999_000);
    },
  );

  it('outlasts a guest purchase on either side of a reload', async () => {
    await openPage();
    assign();
    await spend();
    await reloadPage();
    await spend();
    await expectKept(4_998_000);
  });

  it.each([
    ['with the co-op box', true],
    ['without it', false],
  ])('outlasts a purchase of a guest on a page %s', async (_page, hasBox) => {
    await openPage(hasBox);
    assign();
    await spend();
    await expectKept(4_999_000);
  });

  it('outlasts several purchases', async () => {
    await openPage();
    assign();
    await spend();
    await spend();
    await expectKept(4_998_000);
  });

  it('made during a slow read outlasts it', async () => {
    await openPage();
    const release = holdRead();
    await spend();
    assign();
    await release();
    await expectKept(4_999_000);
  });

  it('made during a slow read outlasts it while another guest buys', async () => {
    await openPage();
    const release = holdRead();
    await spend();
    assign();
    await spend();
    await release();
    await expectKept(4_998_000);
  });

  it('made between two reads outlasts the second', async () => {
    await openPage();
    const first = holdRead();
    await spend();
    await spend();
    const second = holdRead();
    await first();
    assign();
    await second();
    await expectKept(4_998_000);
  });

  it.each(['during', 'after'])(
    'made %s a read that failed outlasts the next one',
    async (when) => {
      await openPage();
      const release = holdRead();
      await spend();
      if (when === 'during') assign();
      await release(false);
      if (when === 'after') assign();
      await act(async () => beat());
      await pass();
      await expectKept(4_999_000);
    },
  );

  it("outlasts the host's own command, which its page reads after too", async () => {
    await openPage();
    assign();
    await act(async () => {
      const answered = await sendCoopGmIntervention(campaign(), {
        kind: 'ApplyGmIntervention',
        campaignId: CAMPAIGN_ID,
        intentId: 'correction',
        payload: {
          interventionId: 'correction',
          deltaCBills: -1_000,
          summary: 'Correction',
        },
      });
      expect(answered).toEqual({ kind: 'accepted' });
      // As the ledger, hiring and contract pages do.
      await persistence().refreshAfterCommittedCommand({
        kind: 'committed',
        state: { campaignId: CAMPAIGN_ID },
      });
    });
    await expectKept(4_999_000);
  });

  it.each([
    [
      'a doctor',
      () => chooseDoctor('ann', 'doc'),
      () => person('ann').assignedDoctorId,
      'doc',
    ],
    [
      'the commander',
      () => nameCommander('ann'),
      () => person('ann').isCommander,
      true,
    ],
  ])('is kept when it is %s', async (_what, change, read, value) => {
    await openPage();
    act(() => expect(change().applied).toBe(true));
    await spend();
    expect(read()).toBe(value);
    expect(persistence().dirty).toBe(true);
  });

  it.each([false, true])(
    'does not duplicate a recruit already on the page (different details %s)',
    async (changed) => {
      await openPage();
      assign();
      const recruit = newPilot('hired-offer', CampaignPersonnelRole.PILOT);
      act(() => {
        roster().addPilot(recruit);
      });
      const snapshot = snapshotCampaignRoster(CAMPAIGN_ID, roster());
      expect(snapshot).toBeDefined();
      const shown = snapshot!.pilots.find(
        ({ pilotId }) => pilotId === recruit.pilotId,
      )!;
      rowRoster(({ pilots }) => ({
        pilots: [...pilots, changed ? { ...shown, rankIndex: 3 } : shown],
      }));

      await spend();
      expect(
        roster().pilots.filter(({ pilotId }) => pilotId === recruit.pilotId),
      ).toHaveLength(1);
      expect(person(recruit.pilotId).rankIndex).toBe(changed ? 3 : 0);
      if (changed) {
        expect(told()).toBe(1);
        expect(seat()).toBeUndefined();
      } else {
        await expectKept(4_999_000);
      }
      expect(
        row.body.rosterProjection?.pilots.filter(
          ({ pilotId }) => pilotId === recruit.pilotId,
        ),
      ).toHaveLength(1);
    },
  );

  it('stays beside the recruit a hire put in the row', async () => {
    await openPage();
    assign();
    rowRoster(({ pilots }) => ({
      pilots: [
        ...pilots,
        { ...pilots[0], pilotId: 'hired-offer', pilotName: 'Recruit' },
      ],
    }));
    await spend();
    await spend();
    expect(roster().pilots.map(({ pilotId }) => pilotId)).toEqual([
      'ann',
      'doc',
      'hired-offer',
    ]);
    await expectKept(4_998_000);
    expect(
      row.body.rosterProjection?.pilots.map(({ pilotId }) => pilotId),
    ).toEqual(['ann', 'doc', 'hired-offer']);
  });

  it('is the whole roster when the row had none before a hire', async () => {
    const { rosterProjection: people, ...body } = row.body;
    row = { ...row, version: row.version + 1, body };
    await act(async () => {
      expect(await persistence().loadCampaign(CAMPAIGN_ID)).toBe(true);
    });
    await openPage();
    expect(persistence().dirty).toBe(false);
    const recruit = { ...people!.pilots[0], pilotId: 'hired-offer' };
    row = {
      ...row,
      body: {
        ...row.body,
        rosterProjection: { ...people!, units: [], pilots: [recruit] },
      },
    };
    await spend();
    expect(roster().units).toHaveLength(1);
    expect(roster().pilots.map(({ pilotId }) => pilotId)).toEqual([
      'ann',
      'doc',
      'hired-offer',
    ]);
    assign();
    await expectKept(4_999_000);
  });

  it('outlasts a guest purchase while a day waits for the pilot records', async () => {
    await openPage();
    assign();
    const answered = holdRequest('GET', '/api/pilots');
    await startDay(false);
    expect(useCampaignStore().getState().dayAdvanceInFlight).toBe(true);
    await spend();
    await answered();
    await expectKept(4_999_000);
  });

  it('takes the readiness a command gave its unit', async () => {
    await openPage();
    assign();
    rowRoster(({ units }) => ({
      units: units.map((unit) => ({ ...unit, readiness: 'Damaged' })),
    }));
    await spend();
    expect(roster().units[0]?.readiness).toBe('Damaged');
    await expectKept(4_999_000);
  });
});

describe('the saved roster stands', () => {
  it('and the page stays saved when the host changed nothing', async () => {
    await openPage();
    await spend();
    expect(balance()).toBe(4_999_000);
    expect(persistence().dirty).toBe(false);
  });

  it('when another window changed it too, and the host is told', async () => {
    await openPage();
    assign();
    rowRoster(({ pilots }) => ({
      pilots: pilots.map((pilot) => ({ ...pilot, rankIndex: 3 })),
    }));
    await spend();
    expect(seat()).toBeUndefined();
    expect(person('ann').rankIndex).toBe(3);
    expect(persistence().dirty).toBe(false);
    expect(notices()).toEqual([ROSTER_REPLACED]);
  });

  it('when a hire is not all that changed in it, and the host is told', async () => {
    await openPage();
    assign();
    rowRoster(({ pilots }) => ({
      pilots: [
        ...pilots.map((pilot) => ({ ...pilot, rankIndex: 3 })),
        { ...pilots[0], pilotId: 'hired-offer', pilotName: 'Recruit' },
      ],
    }));
    await spend();
    expect(seat()).toBeUndefined();
    expect(person('ann').rankIndex).toBe(3);
    expect(person('hired-offer').pilotName).toBe('Recruit');
    expect(told()).toBe(1);
  });

  it('over a unit whose payment the row lacks, when it had no roster before', async () => {
    const { rosterProjection: people, ...body } = row.body;
    row = { ...row, version: row.version + 1, body };
    await act(async () => {
      expect(await persistence().loadCampaign(CAMPAIGN_ID)).toBe(true);
    });
    await openPage();
    const { finances } = campaign();
    const payment = {
      id: 'tx-purchase-atlas',
      type: TransactionType.UnitPurchase,
      amount: new Money(5_000),
      date: campaign().currentDate,
      description: 'Bought Atlas',
    };
    act(() =>
      useCampaignStore().setState({
        campaign: {
          ...campaign(),
          finances: {
            ...finances,
            balance: finances.balance.subtract(payment.amount),
            transactions: [...finances.transactions, payment],
          },
        },
      }),
    );
    act(() => persistence().markDirty());
    row = {
      ...row,
      body: {
        ...row.body,
        rosterProjection: {
          campaignId: CAMPAIGN_ID,
          units: [],
          pilots: [{ ...people!.pilots[0], pilotId: 'hired-offer' }],
          missions: [],
          activeMissionId: null,
          missionCount: 0,
        },
      },
    };
    await spend();
    expect(balance()).toBe(4_999_000);
    expect(roster().units).toEqual([]);
    expect(told()).toBeGreaterThan(0);
  });

  /** The page has the company of a row that has no roster. */
  async function openWithoutSavedRoster(): Promise<void> {
    const { rosterProjection: _people, ...body } = row.body;
    row = { ...row, version: row.version + 1, body };
    await act(async () => {
      expect(await persistence().loadCampaign(CAMPAIGN_ID)).toBe(true);
    });
    await openPage();
  }

  it('without an assignment whose save fails, when no save has had a roster', async () => {
    await openWithoutSavedRoster();
    assign();
    await spend();
    expect(seat()).toBe('ann');
    globalThis.fetch = (async (url: string, init?: RequestInit) =>
      init?.method === 'PUT'
        ? json({}, 400)
        : campaignsRow(url, init)) as typeof fetch;
    await save();
    expect(seat()).toBeUndefined();
    expect(roster().units).toHaveLength(1);
    expect(roster().pilots).toHaveLength(2);
  });

  it('without a unit whose payment is lost, when no save has had a roster', async () => {
    await openWithoutSavedRoster();
    act(() => {
      roster().addUnit({ ...roster().units[0], unitId: 'two' });
      useCampaignStore().setState({
        campaign: { ...campaign(), name: 'With a second Atlas' },
      });
      persistence().markDirty();
    });
    await spend();
    expect(campaign().name).toBe('GM Campaign');
    expect(roster().units.map(({ unitId }) => unitId)).toEqual(['one']);
    expect(roster().pilots).toHaveLength(2);
    expect(told()).toBeGreaterThan(0);
  });

  it.each([1, 2])(
    'over a purchase whose payment is lost to a slow read, with %s guests buying',
    async (guests) => {
      usePilotStore.setState({
        pilots: [
          { id: 'ann', name: 'ann', abilities: [] } as unknown as IPilot,
        ],
      });
      await openPage();
      const release = holdRead();
      await spend();
      act(() => expect(buyImplant('ann', 'vdni').applied).toBe(true));
      if (guests === 2) await spend();
      await release();
      expect(balance()).toBe(START_BALANCE - guests * 1_000);
      expect(person('ann').implants ?? []).toEqual([]);
      expect(told()).toBeGreaterThan(0);
    },
  );

  it.each([
    ['runs again on it', true, false],
    ['is not saved', false, false],
    ['finishes a refit and is not saved', false, true],
  ])(
    'over the roster of a day that %s when a guest buys meanwhile',
    async (_what, isAnswered, isRefit) => {
      rowRoster(({ pilots }) => ({
        pilots: pilots.map((pilot) => ({
          ...pilot,
          status: CampaignPilotStatus.Wounded,
          wounds: 1,
          recoveryTime: 5,
        })),
      }));
      const refitOrders = isRefit ? [ATLAS_REFIT] : [];
      row = {
        ...row,
        version: row.version + 1,
        body: { ...row.body, refitOrders },
      };
      await persistence().loadCampaign(CAMPAIGN_ID);
      await openPage();
      const start = campaign().currentDate.getTime();
      const page = () => ({
        days: (campaign().currentDate.getTime() - start) / 86_400_000,
        balance: balance(),
        recoveryTime: person('ann').recoveryTime,
        design: roster().units[0]?.unitRef,
      });
      const design = 'atlas-as7-d';
      const answered = holdRequest('PUT', ITEM_URL);
      await startDay();
      // A day costs 100.
      expect(page()).toEqual({
        days: 1,
        balance: 4_999_900,
        recoveryTime: 4,
        design: isRefit ? 'custom-atlas' : design,
      });
      await spend();
      await answered(isAnswered);
      expect(page()).toEqual(
        isAnswered
          ? { days: 1, balance: 4_998_900, recoveryTime: 4, design }
          : { days: 0, balance: 4_999_000, recoveryTime: 5, design },
      );
      expect(
        (toast as jest.Mock).mock.calls.map(([{ message }]) => message),
      ).toEqual(
        isAnswered
          ? []
          : [expect.stringMatching(/^The day advance was not saved/)],
      );
      expect(persistence().dirty).toBe(false);
    },
  );

  it('over a trade that is not confirmed yet', async () => {
    await openPage();
    const trade = beginTradeConfirmation(
      () => true,
      () => true,
      () => true,
      () => true,
    );
    assign();
    await spend();
    trade.finish();
    expect(seat()).toBeUndefined();
  });
});

describe('a read that keeps the roster of the host', () => {
  /** Another window saves the row, with the money it knows. */
  const saveElsewhere = (body: object = {}): void => {
    row = { ...row, version: row.version + 1, body: { ...row.body, ...body } };
  };

  it('warns when opening a newer save replaces a real seat change', async () => {
    await openPage();
    assign();
    expect(seat()).toBe('ann');
    saveElsewhere({ name: 'The other window' });
    await act(async () => {
      expect(await persistence().loadCampaign(CAMPAIGN_ID)).toBe(true);
    });
    expect(campaign().name).toBe('The other window');
    expect(seat()).toBeUndefined();
    expect(told()).toBe(1);
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringMatching(/unsaved changes|unsaved roster/),
      }),
    );
  });

  /** Runs `act` once, in the step in which the page takes a new row. */
  const whenRowIsTaken = (run: () => void): void => {
    const off = useCampaignPersistenceStore.subscribe((state, before) => {
      if (state.baseVersion === before.baseVersion) return;
      off();
      run();
    });
  };

  it('never shows it saved or without the change', async () => {
    await openPage();
    assign();
    const shown: unknown[] = [];
    const offSaves = useCampaignPersistenceStore.subscribe(
      ({ dirty, saveState }) => shown.push([dirty, saveState === 'saved']),
    );
    const offRoster = useCampaignRosterStore.subscribe(({ units }) =>
      shown.push(units[0]?.pilotId),
    );
    await spend();
    offSaves();
    offRoster();
    expect(shown).toContain('ann');
    expect(shown.filter((entry) => entry !== 'ann')).toEqual(
      shown.filter((entry) => entry !== 'ann').map(() => [true, false]),
    );
  });

  it('leaves a later change alone', async () => {
    await openPage();
    assign();
    whenRowIsTaken(() => {
      roster().unassignPilot('ann');
      persistence().markDirty();
    });
    await spend();
    expect(seat()).toBeUndefined();
    expect(persistence().dirty).toBe(true);
  });

  it('leaves the roster of a campaign opened next alone', async () => {
    await openPage();
    assign();
    whenRowIsTaken(() => {
      roster().initRoster('another');
      useCampaignStore()
        .getState()
        .switchCampaign({ ...campaign(), id: 'another' });
    });
    await spend();
    expect(roster().campaignId).toBe('another');
    expect(roster().units).toEqual([]);
  });

  it('lets a save asked for during the read send the change', async () => {
    await openPage();
    const release = holdRead();
    await spend();
    assign();
    const saving = useCampaignStore().getState().saveCampaign();
    await release();
    await act(async () => {
      expect(await saving).toMatchObject({ committed: true });
    });
    expect(savedSeat()).toBe('ann');
    expect(row.body.finances.balance).toBe(4_999_000);
    expect({ saves, told: told() }).toEqual({ saves: [200], told: 0 });
  });

  it('keeps it beside a battle result that waits', async () => {
    await openPage();
    act(() =>
      useCampaignStore().setState({
        campaign: {
          ...campaign(),
          pendingBattleOutcomes: [{ matchId: 'battle' }] as never,
        },
      }),
    );
    assign();
    await spend();
    await expectKept(4_999_000);
  });

  it('puts back the events a row of another window lacks', async () => {
    rowFollowsLog = false;
    await openPage();
    await spend();
    assign();
    saveElsewhere();
    await spend();
    await pass();
    await expectKept(4_998_000);
  });

  it.each([
    ['another server', () => (row = { ...row, instanceId: 'other' })],
    [
      'another room',
      () =>
        saveElsewhere({
          coopSession: createHostCoopSession('XYZ789', 'other'),
        }),
    ],
  ])('does not put it on the row of %s', async (_what, change) => {
    await openPage();
    assign();
    change();
    await spend();
    expect(seat()).toBeUndefined();
    expect(told()).toBe(1);
  });

  it.each([
    ['', false],
    [' and was read over the same row', true],
  ])(
    'gives up both halves when the campaign was changed too%s',
    async (_when, isReadBefore) => {
      await openPage();
      act(() =>
        useCampaignStore().setState({
          campaign: { ...campaign(), description: 'Changed here' },
        }),
      );
      assign();
      if (isReadBefore) {
        await act(async () => {
          await persistence().refreshAfterCommittedCommand({
            kind: 'committed',
            state: { campaignId: CAMPAIGN_ID },
          });
        });
        expect(seat()).toBe('ann');
      }
      await spend();
      expect(campaign().description).not.toBe('Changed here');
      expect(seat()).toBeUndefined();
      expect(persistence().dirty).toBe(false);
      expect(notices()).toEqual([CAMPAIGN_REPLACED]);
    },
  );

  const describeHere = (): void =>
    act(() =>
      useCampaignStore().setState({
        campaign: { ...campaign(), description: 'Changed here' },
      }),
    );
  const unassign = (): void =>
    act(() => {
      roster().unassignPilot('ann');
      persistence().markDirty();
    });
  /** The purchase of a guest, which only the page and the room have so far. */
  const buyBesideRow = async (): Promise<void> => {
    rowFollowsLog = false;
    await spend();
    expect({ balance: balance(), dirty: persistence().dirty }).toEqual({
      balance: 4_999_000,
      dirty: true,
    });
  };
  const readAfterCommand = (
    ...context: [] | [{ isCurrent: () => boolean }]
  ): Promise<boolean> =>
    persistence().refreshAfterCommittedCommand(
      { kind: 'committed', state: { campaignId: CAMPAIGN_ID } },
      ...context,
    );

  describe.each([
    ['opening it again', () => persistence().loadCampaign(CAMPAIGN_ID)],
    ['a read after a command', () => readAfterCommand()],
    [
      'a guarded read after a command',
      () => readAfterCommand({ isCurrent: () => true }),
    ],
  ])('and reads the row by %s', (_how, read) => {
    const takeRow = async (): Promise<void> => {
      await act(async () => expect(await read()).toBe(true));
      await pass();
      expect(campaign().name).toBe('The other window');
    };

    it.each<[string, () => void | Promise<void>]>([
      [
        'a seat given and taken back',
        () => {
          assign();
          unassign();
        },
      ],
      ['the purchase of a guest', buyBesideRow],
      [
        'both',
        async () => {
          assign();
          await buyBesideRow();
          unassign();
        },
      ],
      [
        'a seat taken back while another window changed the roster',
        () => {
          assign();
          unassign();
          rowRoster(({ pilots }) => ({
            pilots: pilots.map((pilot) => ({ ...pilot, rankIndex: 3 })),
          }));
        },
      ],
      [
        'a seat the row has too',
        () => {
          assign();
          rowRoster(() => ({
            ...JSON.parse(
              JSON.stringify(snapshotCampaignRoster(CAMPAIGN_ID, roster())),
            ),
          }));
        },
      ],
    ])('says nothing over %s', async (_what, change) => {
      await openPage();
      await change();
      expect(persistence().dirty).toBe(true);
      saveElsewhere({ name: 'The other window' });
      await takeRow();
      expect(notices()).toEqual([]);
    });

    it.each<[string, () => void | Promise<void>]>([
      ['a new description', describeHere],
      [
        'a new description and a seat',
        () => {
          describeHere();
          assign();
        },
      ],
      [
        'a new description beside a seat taken back',
        () => {
          assign();
          describeHere();
          unassign();
        },
      ],
      [
        'a new description beside the purchase of a guest',
        async () => {
          await buyBesideRow();
          describeHere();
        },
      ],
    ])('names the whole campaign over %s', async (_what, change) => {
      await openPage();
      await change();
      saveElsewhere({ name: 'The other window' });
      await takeRow();
      expect(campaign().description).not.toBe('Changed here');
      expect(notices()).toEqual([CAMPAIGN_REPLACED]);
    });

    it('keeps the roster without warning when the new row still has none', async () => {
      const { rosterProjection: _people, ...body } = row.body;
      row = { ...row, version: row.version + 1, body };
      await act(async () => {
        expect(await persistence().loadCampaign(CAMPAIGN_ID)).toBe(true);
      });
      await openPage();
      const original = roster().units;
      expect(original).toHaveLength(1);
      saveElsewhere({ name: 'The other window' });
      await takeRow();
      expect(roster().units).toEqual(original);
      expect(notices()).toEqual([]);
    });

    it('says nothing of a seat that stays because the row is the same', async () => {
      await openPage();
      assign();
      await act(async () => expect(await read()).toBe(true));
      await pass();
      expect(seat()).toBe('ann');
      expect(persistence().dirty).toBe(true);
      expect(notices()).toEqual([]);
    });

    it('still tells of a battle result beside a seat taken back', async () => {
      await openPage();
      act(() =>
        useCampaignStore().setState({
          campaign: {
            ...campaign(),
            pendingBattleOutcomes: [{ matchId: 'battle' }] as never,
          },
        }),
      );
      assign();
      unassign();
      saveElsewhere({ name: 'The other window' });
      await takeRow();
      expect(notices()).toEqual([expect.stringMatching(/battle result/)]);
    });

    it('names the roster when a seat goes beside the purchase of a guest', async () => {
      await openPage();
      await buyBesideRow();
      assign();
      rowRoster(({ pilots }) => ({
        pilots: pilots.map((pilot) => ({ ...pilot, rankIndex: 3 })),
      }));
      saveElsewhere({ name: 'The other window' });
      await takeRow();
      expect(seat()).toBeUndefined();
      expect(notices()).toEqual([ROSTER_REPLACED]);
    });
  });

  it('is told of when opening replaces a roster that was never saved', async () => {
    const { rosterProjection: people, ...body } = row.body;
    row = { ...row, version: row.version + 1, body };
    await act(async () => {
      expect(await persistence().loadCampaign(CAMPAIGN_ID)).toBe(true);
    });
    await openPage();
    expect(roster().units).toHaveLength(1);
    expect(persistence().dirty).toBe(false);
    saveElsewhere({
      rosterProjection: {
        ...people!,
        units: [],
        pilots: [{ ...people!.pilots[0], pilotId: 'hired-offer' }],
      },
    });
    await act(async () => {
      expect(await persistence().loadCampaign(CAMPAIGN_ID)).toBe(true);
    });
    expect(roster().units).toEqual([]);
    expect(notices()).toEqual([ROSTER_REPLACED]);
  });

  describe.each([
    ['a clean page', () => undefined],
    ['the purchase of a guest', buyBesideRow],
  ])('and looks up the limits of units over %s', (_what, before) => {
    const seatAnn = (): void => {
      roster().assignPilot('one', 'ann');
      persistence().markDirty();
    };
    const change = (changes: object): void =>
      useCampaignStore().setState({
        campaign: { ...campaign(), ...changes },
      });
    const describeNow = (): void => change({ description: 'Changed here' });

    /** Reads a newer row, and `edit` is made while the limits are looked up. */
    const readWhile = async (
      edit: () => void,
      isCurrent = () => true,
    ): Promise<boolean> => {
      await openPage();
      await before();
      saveElsewhere({ name: 'The other window' });
      let isMade = false;
      globalThis.fetch = ((url: string, init?: RequestInit) => {
        if (url !== ITEM_URL && !isMade) {
          isMade = true;
          edit();
          expect(persistence().dirty).toBe(true);
        }
        return campaignsRow(url, init);
      }) as typeof fetch;
      let isRead = false;
      await act(async () => {
        isRead = await readAfterCommand({ isCurrent });
      });
      expect(isMade).toBe(true);
      return isRead;
    };

    it.each<[string, () => void, unknown[]]>([
      ['a seat', seatAnn, [ROSTER_REPLACED]],
      ['a new description', describeNow, [CAMPAIGN_REPLACED]],
      [
        'a new description and a seat',
        () => {
          describeNow();
          seatAnn();
        },
        [CAMPAIGN_REPLACED],
      ],
      [
        'a battle result',
        () => change({ pendingBattleOutcomes: [{ matchId: 'battle' }] }),
        [expect.stringMatching(/battle result/)],
      ],
      [
        'nothing of a seat given and taken back',
        () => {
          seatAnn();
          roster().unassignPilot('ann');
          persistence().markDirty();
        },
        [],
      ],
    ])('tells of %s made meanwhile', async (_edit, edit, expected) => {
      expect(await readWhile(edit)).toBe(true);
      expect(campaign()).toMatchObject({ name: 'The other window' });
      expect(campaign().description).not.toBe('Changed here');
      expect(seat()).toBeUndefined();
      expect(notices()).toEqual(expected);
    });

    it('says nothing when it gives way to the change', async () => {
      const isRead = await readWhile(
        () => {
          describeNow();
          seatAnn();
        },
        () => campaign().description !== 'Changed here',
      );
      expect(isRead).toBe(false);
      expect(campaign()).toMatchObject({
        name: 'GM Campaign',
        description: 'Changed here',
      });
      expect(seat()).toBe('ann');
      expect(persistence().dirty).toBe(true);
      expect(notices()).toEqual([]);
    });
  });

  it.each([
    ['a seat', assign],
    ['a new description', describeHere],
  ])(
    'warns of %s after a reload, when the page has no saved copy to compare',
    async (_what, change) => {
      await openPage();
      await change();
      saveElsewhere({ name: 'The other window' });
      await reloadPage();
      expect(campaign().name).toBe('The other window');
      expect(seat()).toBeUndefined();
      expect(notices()).toEqual([CAMPAIGN_REPLACED]);
    },
  );

  it('knows its own saved campaign again, with a declined offer in it', async () => {
    await openPage();
    act(() =>
      useCampaignStore().setState({
        campaign: {
          ...campaign(),
          contractMarket: {
            generatedOn: '3025-01-01',
            offers: [],
            declinedOfferIds: ['gone'],
          } as never,
          personnelMarket: [],
          partsInventory: undefined,
          description: undefined,
        } as never,
      }),
    );
    await save();
    act(() => expect(nameCommander('ann').applied).toBe(true));
    await spend();
    assign();
    await spend();
    expect(person('ann').isCommander).toBe(true);
    expect({ seat: seat(), dirty: persistence().dirty }).toEqual({
      seat: 'ann',
      dirty: true,
    });
    expect({ balance: balance(), told: told() }).toEqual({
      balance: 4_998_000,
      told: 0,
    });
  });

  it('gives up a unit that only this roster has', async () => {
    await openPage();
    act(() => {
      roster().addUnit({
        unitId: 'two',
        unitRef: 'locust-lct-1v',
        unitName: 'Locust',
        chassisVariant: 'LCT-1V',
        readiness: 'Ready',
      });
      persistence().markDirty();
    });
    await spend();
    expect(roster().units).toHaveLength(1);
    expect(told()).toBe(1);
  });
});

describe('campaign and roster go back together', () => {
  async function start(hasRoster: boolean): Promise<void> {
    if (!hasRoster) {
      const { rosterProjection: _people, ...body } = row.body;
      row = { ...row, version: row.version + 1, body };
      await act(async () => {
        expect(await persistence().loadCampaign(CAMPAIGN_ID)).toBe(true);
      });
    }
    await openPage();
    act(() => {
      roster().addUnit({ ...roster().units[0], unitId: 'two' });
      useCampaignStore().setState({
        campaign: { ...campaign(), name: 'With a second Atlas' },
      });
      persistence().markDirty();
    });
    await pass();
    expect(saves).toEqual([]);
  }
  const result = () => ({
    name: campaign().name,
    units: roster().units.map(({ unitId }) => unitId),
    told: told() > 0,
  });
  const back = { name: 'GM Campaign', units: ['one'], told: true };
  describe.each([
    ['row with a roster', true],
    ['row without a roster', false],
  ])('%s', (_name, hasRoster) => {
    it('refresh after a guest purchase', async () => {
      await start(hasRoster);
      await spend();
      expect(result()).toEqual(back);
    });
    it('reload, then a guest purchase', async () => {
      await start(hasRoster);
      await reloadPage();
      expect(result()).toEqual({
        name: 'With a second Atlas',
        units: ['one', 'two'],
        told: false,
      });
      await spend();
      expect(result()).toEqual(back);
    });
    it('the row moves, then the page opens it again', async () => {
      await start(hasRoster);
      row = { ...row, version: row.version + 1 };
      await act(async () => {
        await persistence().loadCampaign(CAMPAIGN_ID);
      });
      expect(result()).toEqual(back);
    });
  });
});

describe('two windows on a campaign saved without a roster', () => {
  const OTHER = 'campaign-other';

  /** Another window of this browser: its own stores, the same localStorage. */
  function openSecondWindow() {
    let server!: typeof import('@/stores/campaign/useCampaignPersistenceStore');
    let people!: typeof import('@/stores/campaign/useCampaignRosterStore');
    jest.isolateModules(() => {
      const { useCampaignStore: store } = jest.requireActual<
        typeof import('@/stores/campaign/useCampaignStore')
      >('@/stores/campaign/useCampaignStore');
      server = jest.requireActual(
        '@/stores/campaign/useCampaignPersistenceStore',
      );
      people = jest.requireActual('@/stores/campaign/useCampaignRosterStore');
      store();
    });
    return {
      unitIds: () =>
        people.useCampaignRosterStore
          .getState()
          .units.map(({ unitId }) => unitId),
      run: (steps: readonly string[]) =>
        act(async () => {
          for (const step of steps) {
            const store = server.useCampaignPersistenceStore.getState();
            if (step === 'purchase')
              await store.refreshAfterCommittedCommand({
                kind: 'committed',
                state: { campaignId: CAMPAIGN_ID },
              } as never);
            else expect(await store.loadCampaign(step)).toBe(true);
          }
        }),
    };
  }

  const OTHER_WINDOWS: [string, string[]][] = [
    ['opened it once', [OTHER, CAMPAIGN_ID]],
    ['opened it twice', [OTHER, CAMPAIGN_ID, CAMPAIGN_ID]],
    ['opened it and read a purchase', [OTHER, CAMPAIGN_ID, 'purchase']],
  ];

  /** The row has the unit in a force, and no roster. */
  function saveWithoutRoster(): void {
    const { rosterProjection: _people, ...body } = row.body;
    const force: IForce = {
      id: body.rootForceId,
      name: 'GM Campaign',
      subForceIds: [],
      unitIds: ['one'],
      forceType: ForceRole.STANDARD,
      formationLevel: FormationLevel.REGIMENT,
      createdAt: '3025-01-01T00:00:00.000Z',
      updatedAt: '3025-01-01T00:00:00.000Z',
    };
    const forces = [[force.id, force] as const];
    row = { ...row, version: row.version + 1, body: { ...body, forces } };
  }

  function serveOtherCampaign(): void {
    const other = {
      ...row,
      campaignId: OTHER,
      body: {
        ...row.body,
        id: OTHER,
        coopSession: undefined,
        rosterProjection: {
          campaignId: OTHER,
          units: [],
          pilots: [],
          missions: [],
          activeMissionId: null,
          missionCount: 0,
        },
      },
    };
    const readRow = globalThis.fetch;
    globalThis.fetch = (async (url: string, init?: RequestInit) =>
      url === `/api/campaigns/${OTHER}`
        ? json(other)
        : readRow(url, init)) as typeof fetch;
  }

  /** An edit, a reload and a guest's purchase after the other window. */
  async function takeBackAfter(steps: readonly string[]): Promise<void> {
    saveWithoutRoster();
    await act(async () => {
      expect(await persistence().loadCampaign(CAMPAIGN_ID)).toBe(true);
    });
    await openPage();
    serveOtherCampaign();
    await openSecondWindow().run(steps);

    act(() => {
      roster().addUnit({ ...roster().units[0], unitId: 'two' });
      useCampaignStore().setState({
        campaign: { ...campaign(), name: 'With a second Atlas' },
      });
      persistence().markDirty();
    });
    await pass();
    await reloadPage();
    expect(roster().units.map(({ unitId }) => unitId)).toEqual(['one', 'two']);
    await spend();
    expect(campaign().name).toBe('GM Campaign');
  }

  it.each(OTHER_WINDOWS)(
    'goes back to the company after another %s',
    async (_name, steps) => {
      await takeBackAfter(steps);
      expect(roster().units.map(({ unitId }) => unitId)).toEqual(['one']);
      expect(roster().pilots).toHaveLength(2);
    },
  );

  it.each(OTHER_WINDOWS)(
    'keeps the company when its note does not fit and another %s',
    async (_name, steps) => {
      const write = Storage.prototype.setItem;
      const full = jest
        .spyOn(Storage.prototype, 'setItem')
        .mockImplementation(function (this: Storage, key, value) {
          if (key.startsWith('campaign-opened-roster:') && value.length > 300)
            throw new DOMException('full', 'QuotaExceededError');
          write.call(this, key, value);
        });
      try {
        await takeBackAfter(steps);
      } finally {
        full.mockRestore();
      }
      // Without a note the unpaid unit stays too.
      expect(roster().units.map(({ unitId }) => unitId)).toContain('one');
      expect(roster().pilots).toHaveLength(2);
    },
  );

  it.each([
    ['opened it once', 1, false],
    ['opened it twice', 2, false],
    ['opened it twice and reloaded', 2, true],
  ])(
    'takes an unpaid unit back where the company never was, which %s',
    async (_name, loads, reloads) => {
      const unpaid = { ...roster().units[0], unitId: 'unpaid' };
      saveWithoutRoster();
      act(() => roster().initRoster(CAMPAIGN_ID));
      for (let load = 0; load < loads; load += 1)
        await act(async () => {
          expect(await persistence().loadCampaign(CAMPAIGN_ID)).toBe(true);
        });
      await openPage();
      act(() => {
        roster().addUnit(unpaid);
        useCampaignStore().setState({
          campaign: { ...campaign(), name: 'With an unpaid Atlas' },
        });
        persistence().markDirty();
      });
      await pass();
      if (reloads) await reloadPage();
      await spend();
      expect(campaign().name).toBe('GM Campaign');
      expect(roster().units).toEqual([]);

      act(() => {
        useCampaignStore().setState({
          campaign: { ...campaign(), name: 'Renamed' },
        });
        persistence().markDirty();
      });
      await save();
      expect(row.body.name).toBe('Renamed');
      // An empty roster here would replace the company where it is.
      expect(row.body.rosterProjection).toBeUndefined();
    },
  );

  it.each([
    ['that window reads a purchase', false],
    ['this one reloads and reads a purchase', true],
  ])(
    'goes back to the company when another window without it takes the edits over and %s',
    async (_name, isHere) => {
      saveWithoutRoster();
      serveOtherCampaign();
      const second = openSecondWindow();
      await second.run([OTHER, CAMPAIGN_ID, CAMPAIGN_ID]);
      expect(second.unitIds()).toEqual([]);

      await act(async () => {
        expect(await persistence().loadCampaign(CAMPAIGN_ID)).toBe(true);
      });
      await openPage();
      act(() => {
        roster().addUnit({ ...roster().units[0], unitId: 'unpaid' });
        useCampaignStore().setState({
          campaign: { ...campaign(), name: 'With an unpaid Atlas' },
        });
        persistence().markDirty();
      });
      await pass();
      await second.run([OTHER, CAMPAIGN_ID]);
      expect(second.unitIds()).toEqual(['one', 'unpaid']);

      if (isHere) {
        await reloadPage();
        await spend();
        expect(roster().units.map(({ unitId }) => unitId)).toEqual(['one']);
      } else {
        row = { ...row, version: row.version + 1 };
        await second.run(['purchase']);
        expect(second.unitIds()).toEqual(['one']);
      }
    },
  );
});
