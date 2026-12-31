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
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';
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
const told = () => (toast as jest.Mock).mock.calls.length;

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
    expect(told()).toBe(1);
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

  it('over the roster of a day that is still being worked out', async () => {
    await openPage();
    assign();
    act(() => useCampaignStore().setState({ dayAdvanceInFlight: true }));
    await spend();
    act(() => useCampaignStore().setState({ dayAdvanceInFlight: false }));
    expect(seat()).toBeUndefined();
  });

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
      expect(told()).toBe(1);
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
