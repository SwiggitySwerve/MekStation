/**
 * A co-op host hires while the saved campaign has no roster: one saved before
 * campaigns had one, whose company only the host's browser holds, and one that
 * was just created. The Hiring page, its stores, the item route, SQLite and the
 * room are real; only the wire between them runs in process.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';

import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import {
  bearerOf,
  fixtureOffer,
  intentOf,
  mintIdentity,
  routeCampaignFetch,
  useTempCampaignDatabase,
} from '@/__tests__/api/campaigns/campaignJournalEffectsFixture';
import { authoritativeStateFromSerializedCampaign } from '@/lib/campaign/authority/campaignSourceGenesis';
import {
  _resetCampaignSyncTransportsForTest,
  registerCampaignSyncTransport,
  type CampaignSyncFrameHandler,
} from '@/lib/campaign/coop/campaignSyncTransport';
import {
  rememberHostedCoopMatch,
  storeCoopCampaignToken,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
  type ICampaignHostRegistryEntry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import HiringPage from '@/pages/gameplay/campaigns/[id]/hiring';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';

jest.mock('@/pages-modules/gameplay/campaigns/campaignPageShell', () => ({
  useCampaignPageShell: () => {
    const store = jest
      .requireActual('@/stores/campaign/useCampaignStore')
      .useCampaignStore();
    return { campaign: store().campaign, store, isClient: true };
  },
  useCampaignLoadStatus: () => ({}),
  renderPendingCampaignPage: () => null,
  getLoadedCampaign: (shell: { campaign: unknown }) => shell.campaign,
  CampaignPageFrameFromShell: ({ children }: React.PropsWithChildren) => (
    <div>{children}</div>
  ),
  CampaignCommandBody: ({
    actionError,
    children,
  }: React.PropsWithChildren<{ actionError: string | null }>) => (
    <>
      <p data-testid="command-error">{actionError}</p>
      {children}
    </>
  ),
}));

const ROOM = 'ABC234';
const MATCH = 'match-coop-hire';
const START = 5_000_000;
const COMPANY = {
  units: ['atlas', 'locust'],
  people: ['ann', 'doc'],
  paid: [['tx-atlas', 9_000]],
  balance: START,
};

const live = (): ICampaignWithCommand => campaignStore().getState().campaign!;
const roster = () => useCampaignRosterStore.getState();
const persistence = () => useCampaignPersistenceStore.getState();
const save = () => persistence().saveCampaign();
const told = () => screen.getByTestId('command-error').textContent;

function row(id = live().id): SerializedCampaign {
  const read = readCampaign(id);
  if (read.kind !== 'ok') throw new Error(read.kind);
  return read.record;
}

/** The company as the saved campaign has it; without a roster, no lists. */
function savedCompany() {
  const { finances, rosterProjection } = row().body;
  return {
    units: rosterProjection?.units.map(({ unitId }) => unitId),
    people: rosterProjection?.pilots.map(({ pilotId }) => pilotId),
    paid: finances.transactions.map(({ id, amount }) => [id, amount]),
    balance: finances.balance,
  };
}

/** The company as the page shows it. */
function shownCompany() {
  const { finances } = live();
  return {
    units: roster().units.map(({ unitId }) => unitId),
    people: roster().pilots.map(({ pilotId }) => pilotId),
    paid: finances.transactions.map(({ id, amount }) => [id, amount.amount]),
    balance: finances.balance.amount,
  };
}

/** `company` after Anna, or Anna and Boris, were hired. */
function withHired(
  company: typeof COMPANY,
  ...ids: ('anna' | 'boris')[]
): typeof COMPANY {
  return {
    units: company.units,
    people: [...company.people, ...ids.map((id) => `hired-${id}`)],
    paid: [
      ...company.paid,
      ...ids.map((id): [string, number] => [`tx-hire-${id}`, 12_000]),
    ],
    balance: company.balance - 12_000 * ids.length,
  };
}

function addUnit(unitId: string): void {
  const force = live().forces.get(live().rootForceId)!;
  roster().addUnit({
    unitId,
    unitRef: 'atlas-as7-d',
    unitSource: 'canonical',
    unitName: unitId,
    chassisVariant: 'AS7-D',
    readiness: 'Ready',
  });
  campaignStore().setState({
    campaign: {
      ...live(),
      forces: new Map(live().forces).set(force.id, {
        ...force,
        unitIds: [...force.unitIds, unitId],
      }),
    },
  });
}

/** Pays `amount` on the page alone. */
function pay(id: string, amount: number): void {
  const { finances } = live();
  campaignStore().setState({
    campaign: {
      ...live(),
      finances: {
        ...finances,
        balance: finances.balance.subtract(new Money(amount)),
        transactions: [
          ...finances.transactions,
          {
            id,
            type: TransactionType.UnitPurchase,
            amount: new Money(amount),
            date: live().currentDate,
            description: id,
          },
        ],
      },
    },
  });
}

/** A new host campaign with two offers, as Create Co-op makes it: no roster. */
function createHosted(): string {
  const id = campaignStore().getState().createCampaign('Hire Co', 'mercenary');
  campaignStore().setState({
    campaign: {
      ...live(),
      finances: { transactions: [], balance: new Money(START) },
      personnelMarket: [
        fixtureOffer('anna', 'Anna'),
        fixtureOffer('boris', 'Boris'),
      ],
    } as ICampaignWithCommand,
  });
  return id;
}

/** Puts the saved campaign in a live room and the page's connection on it. */
async function openRoom(): Promise<ICampaignHostRegistryEntry> {
  const entry = await getCampaignHostRegistry().register(MATCH, {
    campaignId: live().id,
    hostPlayerId: hostId,
    roomCode: ROOM,
    state: authoritativeStateFromSerializedCampaign(row()),
  });
  const listeners = new Set<CampaignSyncFrameHandler>();
  const tell = (message: object): void =>
    listeners.forEach((listener) =>
      listener({ matchId: MATCH, ...message } as unknown as IServerMessage),
    );
  registerCampaignSyncTransport({
    matchId: MATCH,
    playerId: hostId,
    role: 'host',
    sendProposal: jest.fn(),
    sendDecision: jest.fn(),
    sendHostIntent: (intent) => {
      const { intentId } = intent;
      void entry.host.applyHostIntent(intent).then(
        (result) =>
          result.ok
            ? result.events.forEach((event) =>
                tell({ kind: 'CampaignEvent', event }),
              )
            : tell({ kind: 'Error', reason: result.reason, intentId }),
        (error) => tell({ kind: 'Error', reason: String(error), intentId }),
      );
    },
    sendParticipation: jest.fn(),
    onFrame: (handler) => {
      listeners.add(handler);
      return () => listeners.delete(handler);
    },
    onError: () => () => undefined,
    close: jest.fn(),
    lastSeq: () => 0,
  });
  return entry;
}

let hostId: string;

/**
 * The host opens a campaign last saved by a version without rosters: its
 * company of two units, two people and one payment is in this browser only.
 */
async function openOlderCampaign(): Promise<ICampaignHostRegistryEntry> {
  const id = createHosted();
  roster().initRoster(id);
  addUnit('atlas');
  addUnit('locust');
  for (const [pilotId, primaryRole] of [
    ['ann', CampaignPersonnelRole.PILOT],
    ['doc', CampaignPersonnelRole.DOCTOR],
  ] as const)
    roster().addPilot({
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
  pay('tx-atlas', 9_000);
  const { finances } = live();
  campaignStore().setState({
    campaign: {
      ...live(),
      coopSession: createHostCoopSession(ROOM, MATCH),
      finances: { ...finances, balance: new Money(START) },
    },
  });
  expect((await save()).status).toBe('saved');
  getSQLiteService()
    .getDatabase()
    .prepare(
      `UPDATE campaigns SET payload = json_remove(payload, '$.body.rosterProjection') WHERE id = ?`,
    )
    .run(id);
  expect(savedCompany()).toEqual({
    ...COMPANY,
    units: undefined,
    people: undefined,
  });
  persistence().reset();
  expect(await persistence().loadCampaign(id)).toBe(true);
  expect(shownCompany()).toEqual(COMPANY);
  return openRoom();
}

/** Opens the campaign again from the server, on a browser without a copy. */
async function openElsewhere(): Promise<void> {
  const { id } = live();
  resetCampaignStore();
  roster().reset();
  persistence().reset();
  expect(await persistence().loadCampaign(id)).toBe(true);
}

/** Presses Hire and waits until the button is free again. */
async function hire(offerId: string): Promise<void> {
  const name = `candidate-hire-${offerId}`;
  await act(async () => {
    fireEvent.click(screen.getByTestId(name));
  });
  for (let turn = 0; turn < 400; turn += 1) {
    const button = screen.queryByTestId(name);
    if (!button || button.getAttribute('disabled') === null) return;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
  }
  throw new Error(`${name} is still held`);
}

describe('a co-op hire in a campaign saved without a roster', () => {
  useTempCampaignDatabase('coop-hire-');
  let fetchSpy: jest.SpyInstance;

  beforeEach(async () => {
    localStorage.clear();
    resetCampaignStore();
    roster().reset();
    persistence().reset();
    fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockImplementation(routeCampaignFetch);
    const host = await bearerOf(await mintIdentity('hire-host'));
    hostId = host.playerId;
    storeCoopCampaignToken({
      matchId: MATCH,
      playerId: hostId,
      wireToken: host.wire,
      displayName: 'Host',
    });
    rememberHostedCoopMatch(MATCH, hostId);
  });

  afterEach(() => {
    _resetCampaignSyncTransportsForTest();
    _resetCampaignHostRegistry();
  });

  it('keeps the company of an older campaign through two hires, a command and a reload', async () => {
    const { host } = await openOlderCampaign();
    render(<HiringPage />);

    await hire('anna');
    expect(told()).toBe('');
    expect(savedCompany()).toEqual(withHired(COMPANY, 'anna'));
    expect(shownCompany()).toEqual(withHired(COMPANY, 'anna'));

    // Neither the next command nor the next hire waits for a save.
    const amount = { amount: 1_000, reason: 'Ammo' };
    await host.applyHostIntent(
      intentOf(live().id, 'spend', 'SpendFunds', amount),
    );
    await hire('boris');
    const hired = withHired(COMPANY, 'anna', 'boris');
    const after = { ...hired, balance: hired.balance - 1_000 };
    expect(savedCompany()).toEqual(after);

    await openElsewhere();
    expect(shownCompany()).toEqual(after);
  });

  it.each([
    ['without a saved roster', false],
    ['whose roster is saved', true],
  ])('saves an unsaved purchase of a campaign %s first', async (_, isSaved) => {
    await openOlderCampaign();
    if (isSaved) expect((await save()).status).toBe('saved');
    act(() => {
      addUnit('raven');
      pay('tx-raven', 40_000);
      persistence().markDirty();
    });
    const bought = {
      ...COMPANY,
      units: [...COMPANY.units, 'raven'],
      paid: [...COMPANY.paid, ['tx-raven', 40_000]] as [string, number][],
      balance: START - 40_000,
    };
    render(<HiringPage />);

    await hire('anna');
    expect(savedCompany()).toEqual(withHired(bought, 'anna'));
    expect(shownCompany()).toEqual(withHired(bought, 'anna'));
  });

  it('hires nobody and keeps the company when that save fails', async () => {
    await openOlderCampaign();
    render(<HiringPage />);
    fetchSpy.mockImplementationOnce(async () => ({
      ok: false,
      status: 400,
      json: async () => ({}),
    }));

    await hire('anna');
    expect(told()).not.toBe('');
    expect(savedCompany()).toMatchObject({
      units: undefined,
      paid: COMPANY.paid,
      balance: START,
    });
    expect(shownCompany()).toEqual(COMPANY);

    await hire('anna');
    expect(told()).toBe('');
    expect(savedCompany()).toEqual(withHired(COMPANY, 'anna'));
  });

  it('keeps the company when a guest spent first, and hires on the next try', async () => {
    const { host } = await openOlderCampaign();
    render(<HiringPage />);
    const amount = { amount: 1_000, reason: 'Ammo' };
    await host.applyHostIntent(
      intentOf(live().id, 'spend', 'SpendFunds', amount),
    );
    const spent = { ...COMPANY, balance: START - 1_000 };

    await hire('anna');
    expect(told()).not.toBe('');
    expect(shownCompany()).toEqual(spent);
    expect(savedCompany().paid).toEqual(COMPANY.paid);

    await hire('anna');
    expect(savedCompany()).toEqual(withHired(spent, 'anna'));
  });

  it('is refused on a browser that does not have the company', async () => {
    await openOlderCampaign();
    await openElsewhere();
    expect(shownCompany()).toMatchObject({ units: [], people: [] });
    render(<HiringPage />);

    await hire('anna');
    expect(told()).toMatch(/units/i);
    // An empty roster here must not become the saved one either.
    expect(savedCompany()).toEqual({
      ...COMPANY,
      units: undefined,
      people: undefined,
    });
  });

  it('starts the roster of a new campaign at its first save', async () => {
    const other = createHosted();
    roster().initRoster(other);
    addUnit('elsewhere');
    expect((await save()).status).toBe('saved');

    const id = createHosted();
    expect((await save()).status).toBe('saved');
    // The room is attached by a second save, before the campaign is opened.
    campaignStore().setState({
      campaign: { ...live(), coopSession: createHostCoopSession(ROOM, MATCH) },
    });
    expect((await save()).status).toBe('saved');
    expect(row(id).body.rosterProjection).toMatchObject({
      campaignId: id,
      units: [],
      pilots: [],
    });
    // Taking a failed creation back still finds the company before it.
    expect(roster().campaignId).toBe(other);

    persistence().reset();
    expect(await persistence().loadCampaign(id)).toBe(true);
    await openRoom();
    render(<HiringPage />);
    await hire('anna');
    const empty = { units: [], people: [], paid: [], balance: START };
    expect(savedCompany()).toEqual(withHired(empty, 'anna'));
    expect(shownCompany()).toEqual(withHired(empty, 'anna'));
  });
});
