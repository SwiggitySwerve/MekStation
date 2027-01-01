/**
 * The co-op host buys and sells units with its own campaign save; the campaign
 * server commits it and the guests read it.
 *
 * The real item route, real SQLite on a temp file, real bearers, a live co-op
 * host in the shared registry with a guest on its live delivery, and the real
 * campaign, roster and persistence stores. Only `fetch` is routed to the route
 * in process, and the design a sale is valued from is supplied.
 */
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';

import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type {
  ICampaignAuthoritativeState,
  ICampaignEvent,
} from '@/types/campaign/CampaignSync';
import type { IContractTermSteps } from '@/types/campaign/contracts/contractTerms';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import {
  bearerOf,
  callId,
  mintIdentity,
  replayed,
  routeCampaignFetch,
  useTempCampaignDatabase,
} from '@/__tests__/api/campaigns/campaignJournalEffectsFixture';
import { previewCorrection } from '@/components/campaign/gm/__tests__/gmLedger.test-support';
import { authoritativeStateFromSerializedCampaign } from '@/lib/campaign/authority/campaignSourceGenesis';
import { generateAtBContracts } from '@/lib/campaign/contractMarket';
import { moveTerm } from '@/lib/campaign/contracts/contractTerms';
import { projectAuthoritativeStateOntoCampaign } from '@/lib/campaign/coop/campaignMirrorProjection';
import {
  _resetCampaignSyncTransportsForTest,
  registerCampaignSyncTransport,
  type ICampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import {
  rememberHostedCoopMatch,
  storeCoopCampaignToken,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { _resetCoopRuntimeSessions } from '@/lib/campaign/coop/coopRuntimeSession';
import { fetchAssignedDesign } from '@/lib/campaign/fetchAssignedDesign';
import { COOP_GUEST_TRADE_REFUSAL } from '@/lib/campaign/markets/offerLifecycle';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
  type ICampaignHostRegistryEntry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import { getDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';
import { useCampaignMirrorStore } from '@/lib/p2p/campaignMirrorStore';
import { loadStarMap } from '@/lib/starmap/starMap';
import ContractMarketPage from '@/pages/gameplay/campaigns/[id]/contract-market';
import GmLedgerPage from '@/pages/gameplay/campaigns/[id]/gm-ledger';
import HiringPage from '@/pages/gameplay/campaigns/[id]/hiring';
import UnitMarketPage from '@/pages/gameplay/campaigns/[id]/unit-market';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { getEquipmentLoader } from '@/services/equipment/EquipmentLoaderService';
import {
  SAMPLE_CANDIDATES,
  SAMPLE_OFFERS,
} from '@/stores/campaign/__fixtures__/commandFixtures';
import { chooseBattleLoss } from '@/stores/campaign/battleLossActions';
import {
  addAcquisitionRequest,
  removeAcquisitionRequest,
} from '@/stores/campaign/campaignCommandActions';
import {
  installCampaignPersistenceWiring,
  uninstallCampaignPersistenceWiring,
} from '@/stores/campaign/campaignPersistenceWiring';
import { agreeContractTerms } from '@/stores/campaign/contractNegotiationActions';
import { defaultOnLoan } from '@/stores/campaign/loanDefaultActions';
import { saveTrade } from '@/stores/campaign/saveTrade';
import {
  buyUnit,
  quoteUnitSale,
  sellUnit,
} from '@/stores/campaign/unitMarketActions';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { campaignDateFrom } from '@/types/campaign/campaignStart';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import {
  UnitMarketRarity,
  UnitMarketType,
} from '@/types/campaign/markets/marketTypes';
import { Money } from '@/types/campaign/Money';
import { createInitialCombatState } from '@/types/campaign/UnitCombatState';

import { skipPauses } from './storeApi.test-helpers';

// A month start draws contract offers, which need the map.
beforeAll(loadStarMap);

jest.mock('@/lib/campaign/fetchAssignedDesign', () => ({
  fetchAssignedDesign: jest.fn(),
}));
jest.mock('@/pages-modules/gameplay/campaigns/campaignPageShell', () => ({
  useCampaignPageShell: () => {
    const store = jest
      .requireActual('@/stores/campaign/useCampaignStore')
      .useCampaignStore();
    const campaign = store().campaign;
    // As the real shell does, so an open guest page follows the host's record.
    jest
      .requireActual('@/pages-modules/gameplay/campaigns/useGuestRecordRefresh')
      .useGuestRecordRefresh(campaign);
    return { campaign, store, isClient: true };
  },
  useCampaignLoadStatus: () => ({}),
  renderPendingCampaignPage: () => null,
  getLoadedCampaign: (shell: { campaign: unknown }) => shell.campaign,
  CampaignPageFrameFromShell: ({ children }: React.PropsWithChildren) => (
    <div>{children}</div>
  ),
  CampaignCommandBody: ({ children }: React.PropsWithChildren) => children,
}));

const ROOM = 'ABC234';
const MATCH = 'match-coop-trade';
const START = 5_000_000;
const PRICE = 1_663_640;
const BOUGHT = 'bought-umo-1';
const DESIGN = JSON.parse(
  fs.readFileSync(
    path.join(
      process.cwd(),
      'public/data/units/battlemechs/1-age-of-war/standard/Locust LCT-1V.json',
    ),
    'utf8',
  ),
) as Record<string, unknown>;

const live = (): ICampaignWithCommand => campaignStore().getState().campaign!;
const roster = () => useCampaignRosterStore.getState();
const row = (): SerializedCampaign => {
  const read = readCampaign(live().id);
  if (read.kind !== 'ok') throw new Error(read.kind);
  return read.record;
};
const rowUnits = () =>
  row().body.rosterProjection?.units.map(({ unitId }) => unitId) ?? [];
const rowForceUnits = () =>
  row().body.forces.flatMap(([, force]) => force.unitIds);
const rowTransactions = () =>
  row().body.finances.transactions.map(({ id }) => id);

interface ISession {
  readonly entry: ICampaignHostRegistryEntry;
  /** Every campaign state the guest was sent. */
  readonly guest: ICampaignAuthoritativeState[];
  readonly hostWire: string;
  readonly memberWire: string;
}

const save = () => useCampaignPersistenceStore.getState().saveCampaign();

/** A saved co-op host campaign with one unit offer, hosted live, a guest attached. */
async function hostSession(start = '3025-01-01'): Promise<ISession> {
  const store = campaignStore();
  const id = store
    .getState()
    .createCampaign('Co-op Trade', 'mercenary', undefined, {
      coopSession: createHostCoopSession(ROOM, MATCH),
      startDate: campaignDateFrom(start),
    });
  roster().initRoster(id);
  store.setState({
    campaign: {
      ...live(),
      currentDate: campaignDateFrom(start.replace(/1$/, '2')),
      finances: { transactions: [], balance: new Money(START) },
      personnelMarket: [
        { ...SAMPLE_CANDIDATES[0], expirationDate: '3999-12-31' },
      ],
      unitMarket: [
        {
          id: 'umo-1',
          unitId: 'locust-lct-1v',
          unitName: 'Locust LCT-1V',
          rarity: UnitMarketRarity.UNCOMMON,
          marketType: UnitMarketType.OPEN,
          quality: 'C',
          pricePercent: 110,
          baseCost: 1_512_400,
          expirationDate: '3025-01-31',
        },
      ],
    } as ICampaignWithCommand,
  });
  expect((await save()).status).toBe('saved');

  const host = await bearerOf(await mintIdentity('trade-host'));
  const member = await bearerOf(await mintIdentity('trade-guest'));
  storeCoopCampaignToken({
    matchId: MATCH,
    playerId: host.playerId,
    wireToken: host.wire,
    displayName: 'Host',
  });
  rememberHostedCoopMatch(MATCH, host.playerId);
  const entry = await getCampaignHostRegistry().register(MATCH, {
    campaignId: id,
    hostPlayerId: host.playerId,
    roomCode: ROOM,
    state: authoritativeStateFromSerializedCampaign(row()),
  });
  const guest: ICampaignAuthoritativeState[] = [];
  entry.syncSession.attachLiveParticipant((event: ICampaignEvent) => {
    if (event.type === 'CampaignSnapshotPublished')
      guest.push(event.payload.state);
  }, 'guest-player');
  return { entry, guest, hostWire: host.wire, memberWire: member.wire };
}

/** What a browser tab holds, to be put back as a second tab of the same host. */
function takeTab(): () => void {
  const { campaign, forcesStore, missionsStore } = campaignStore().getState();
  const units = roster();
  const persisted = useCampaignPersistenceStore.getState();
  return () => {
    // Data only: the campaign store may have been rebuilt since.
    campaignStore().setState({ campaign, forcesStore, missionsStore });
    useCampaignRosterStore.setState(units, true);
    useCampaignPersistenceStore.setState(persisted, true);
  };
}

beforeAll(async () => {
  const read = async (url: string) => ({
    ok: true,
    status: 200,
    json: async () =>
      JSON.parse(
        fs.readFileSync(path.join(process.cwd(), 'public', url), 'utf8'),
      ) as unknown,
  });
  const before = global.fetch;
  global.fetch = read as unknown as typeof fetch;
  await getEquipmentLoader().loadOfficialEquipment();
  global.fetch = before;
});

describe('co-op unit trade', () => {
  useTempCampaignDatabase('coop-trade-');

  let fetchSpy: jest.SpyInstance;

  beforeEach(() => {
    resetCampaignStore();
    roster().reset();
    useCampaignPersistenceStore.getState().reset();
    useCampaignMirrorStore.getState().reset();
    _resetCoopRuntimeSessions();
    fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockImplementation(routeCampaignFetch);
    jest.mocked(fetchAssignedDesign).mockResolvedValue({
      kind: 'bound',
      unitSource: 'canonical',
      design: DESIGN as never,
      digest: 'a'.repeat(64),
    });
  });

  afterEach(() => {
    _resetCampaignHostRegistry();
  });

  /** Let the server finish, then lose its reply on the way to the host. */
  function loseAnswer(): () => number {
    skipPauses();
    let status = 0;
    fetchSpy.mockImplementationOnce(async (input, init) => {
      status = (await routeCampaignFetch(input, init)).status;
      throw new TypeError('Failed to fetch');
    });
    return () => status;
  }

  const serverBusy = async () => ({
    ok: false,
    status: 503,
    json: async () => ({}),
  });

  const orderPart = () =>
    saveTrade(() =>
      addAcquisitionRequest({
        partName: 'Medium Laser',
        quantity: 1,
        availability: AvailabilityRating.C,
        isConsumable: false,
      }),
    );

  const rename = () =>
    campaignStore().getState().updateCampaign({ name: 'Later edit' });

  describe('when the host edits a campaign during a trade', () => {
    afterEach(uninstallCampaignPersistenceWiring);

    it.each([
      { trade: 'purchase', status: 400 },
      { trade: 'purchase', status: 503 },
      { trade: 'sale', status: 400 },
    ])(
      'restores the saved roster after a denied $trade and a failed rename ($status)',
      async ({ trade, status }) => {
        await hostSession();
        if (trade === 'sale') {
          expect(await buyUnit('umo-1')).toMatchObject({ applied: true });
        }
        const before = row();
        const savedUnits = rowUnits();
        const sell = async () => {
          const quote = await quoteUnitSale(BOUGHT);
          if (quote.kind !== 'price') throw new Error(quote.reason);
          return sellUnit(BOUGHT, quote.price);
        };
        installCampaignPersistenceWiring();
        let edit: ReturnType<typeof rename> | undefined;
        fetchSpy
          .mockImplementationOnce(async () => {
            edit = rename();
            return { ok: false, status: 400 };
          })
          .mockImplementationOnce(async () => ({ ok: false, status }));

        const result = await (trade === 'sale' ? sell() : buyUnit('umo-1'));
        expect(await edit).toMatchObject({ committed: false });
        expect(result.applied).toBe(false);
        expect(row()).toEqual(before);
        const expectRestored = () => {
          expect(live().name).toBe(before.body.name);
          expect(live().finances.balance.amount).toBe(
            before.body.finances.balance,
          );
          expect(live().forces.get(live().rootForceId)?.unitIds).toEqual(
            savedUnits,
          );
          expect(roster().units.map(({ unitId }) => unitId)).toEqual(
            savedUnits,
          );
          expect(useCampaignPersistenceStore.getState().dirty).toBe(false);
        };
        expectRestored();
        expect(
          await useCampaignPersistenceStore.getState().loadCampaign(live().id),
        ).toBe(true);
        expectRestored();
        expect((await save()).status).toBe('saved');
        expect(rowUnits()).toEqual(savedUnits);
        expect(rowForceUnits()).toEqual(savedUnits);
        expect(row().body.finances).toEqual(before.body.finances);
      },
    );

    it.each([false, true])(
      'confirms an unanswered order only if the queued rename kept it (saved: %s)',
      async (saved) => {
        const { guest } = await hostSession();
        const before = row();
        installCampaignPersistenceWiring();
        skipPauses();
        let edit: ReturnType<typeof rename> | undefined;
        fetchSpy.mockImplementationOnce(async () => {
          edit = rename();
          throw new TypeError('Failed to fetch');
        });
        if (!saved)
          fetchSpy.mockImplementationOnce(async () => ({
            ok: false,
            status: 400,
          }));

        const placed = await orderPart();
        expect(await edit).toMatchObject({ committed: saved });
        expect(placed.applied).toBe(saved);
        expect(live().shoppingList?.items ?? []).toEqual(
          row().body.shoppingList?.items ?? [],
        );
        expect(live().finances.balance.amount).toBe(
          row().body.finances.balance,
        );
        if (saved) {
          expect(row().body.name).toBe('Later edit');
          expect(row().body.shoppingList?.items).toHaveLength(1);
          expect(rowTransactions()).toHaveLength(1);
          expect(guest.at(-1)?.balance).toBeLessThan(START);
        } else {
          expect(row()).toEqual(before);
          expect(guest).toEqual([]);
        }
      },
    );
  });

  it.each([400, 503])(
    'keeps a stored order exactly once when its answer is lost and the rename fails with %i',
    async (status) => {
      await hostSession();
      installCampaignPersistenceWiring();
      skipPauses();
      const before = row();
      let edit: ReturnType<typeof rename> | undefined;
      let code = 0;
      try {
        fetchSpy
          .mockImplementationOnce(async (input, init) => {
            code = (await routeCampaignFetch(input, init)).status;
            edit = rename();
            throw new TypeError('Failed to fetch');
          })
          .mockImplementationOnce(async () => ({ ok: false, status }));
        const ordered = await orderPart();
        expect(await edit).toMatchObject({ committed: false });
        expect(code).toBe(200);
        expect(ordered.applied).toBe(true);
        expect(row().version).toBe(before.version + 1);
        expect(rowTransactions()).toHaveLength(1);
        expect(live().name).toBe(before.body.name);
        expect(live().shoppingList?.items).toHaveLength(1);
        expect(live().finances.transactions.map(({ id }) => id)).toEqual(
          rowTransactions(),
        );
        expect(live().finances.balance.amount).toBe(
          row().body.finances.balance,
        );
        expect(useCampaignPersistenceStore.getState().dirty).toBe(false);
        const stored = row().body;
        expect((await save()).status).toBe('saved');
        expect(row().body.finances).toEqual(stored.finances);
        expect(row().body.shoppingList).toEqual(stored.shoppingList);
      } finally {
        uninstallCampaignPersistenceWiring();
      }
    },
  );

  it('reports a queued rename lost when the refused purchase installs a server copy', async () => {
    const { memberWire } = await hostSession();
    const version = row().version;
    let edit: ReturnType<typeof rename> | undefined;
    let refusal = 0;
    fetchSpy.mockImplementationOnce(async (input, init) => {
      edit = rename();
      const reply = await routeCampaignFetch(input, {
        ...init,
        headers: { Authorization: `Bearer ${memberWire}` },
      });
      refusal = reply.status;
      return reply;
    });

    expect(await buyUnit('umo-1')).toMatchObject({ applied: false });
    const outcome = await edit;
    expect(refusal).toBe(409);
    expect(live().name).toBe('Co-op Trade');
    expect(row().body.name).toBe('Co-op Trade');
    expect(rowUnits()).toEqual([]);
    expect(rowForceUnits()).toEqual([]);
    expect(row().body.finances.balance).toBe(START);
    expect(outcome).toMatchObject({ committed: false });
    expect(row().version).toBe(version);
    expect(live().finances.balance.amount).toBe(START);
    expect(await rename()).toMatchObject({ committed: true });
    expect(row().body.name).toBe('Later edit');
    expect(row().version).toBe(version + 1);
    expect(rowUnits()).toEqual([]);
    expect(rowForceUnits()).toEqual([]);
    expect(row().body.finances.balance).toBe(START);
  });

  it('saves one part order and its cancellation in one revision each', async () => {
    const { guest } = await hostSession();
    const version = row().version;
    expect(await orderPart()).toMatchObject({ applied: true });
    const ordered = row();
    expect(ordered.body.shoppingList?.items).toHaveLength(1);
    expect(ordered.version).toBe(version + 1);
    expect(guest.at(-1)?.balance).toBe(ordered.body.finances.balance);
    const id = ordered.body.shoppingList!.items[0].id;
    expect(await saveTrade(() => removeAcquisitionRequest(id))).toMatchObject({
      applied: true,
    });
    expect(row().body.shoppingList?.items).toEqual([]);
    expect(row().version).toBe(version + 2);
    expect(guest.at(-1)?.balance).toBe(row().body.finances.balance);
  });

  it.each(['refused', 'busy'])(
    'takes back a part order after a single %s reply',
    async (answer) => {
      const { memberWire, guest } = await hostSession();
      const before = row();
      fetchSpy.mockImplementationOnce(
        answer === 'busy'
          ? serverBusy
          : (input, init) =>
              routeCampaignFetch(input, {
                ...init,
                headers: { Authorization: `Bearer ${memberWire}` },
              }),
      );
      expect(await orderPart()).toMatchObject({ applied: false });
      expect(row()).toEqual(before);
      expect(live().finances.balance.amount).toBe(START);
      expect(live().shoppingList?.items ?? []).toEqual([]);
      expect(guest).toEqual([]);

      await campaignStore()
        .getState()
        .updateCampaign({ name: 'After refusal' });
      expect(row().body.name).toBe('After refusal');
      expect(row().body.finances).toEqual(before.body.finances);
      expect(row().body.shoppingList?.items ?? []).toEqual([]);
    },
  );

  it.each([false, true])(
    'keeps a stored part order once after a lost answer (busy on retry: %s)',
    async (busy) => {
      const { guest } = await hostSession();
      const status = loseAnswer();
      if (busy) fetchSpy.mockImplementationOnce(serverBusy);
      expect(await orderPart()).toMatchObject({ applied: true });
      expect(status()).toBe(200);
      const ordered = row();
      expect(ordered.body.finances.balance).toBeLessThan(START);
      expect(ordered.body.finances.transactions).toHaveLength(1);
      expect(ordered.body.shoppingList?.items).toHaveLength(1);
      expect(live().shoppingList).toEqual(ordered.body.shoppingList);
      expect(live().finances.balance.amount).toBe(
        ordered.body.finances.balance,
      );
      expect(guest.at(-1)?.balance).toBe(ordered.body.finances.balance);
      expect((await save()).status).toBe('saved');
      expect(row().body.finances).toEqual(ordered.body.finances);
      expect(row().body.shoppingList).toEqual(ordered.body.shoppingList);
    },
  );

  it.each(['arrives', 'is lost'])(
    'commits a purchase once when its answer %s: record, journal, host and guest agree',
    async (answer) => {
      const { entry, guest } = await hostSession();
      const status = answer === 'is lost' ? loseAnswer() : undefined;

      expect(await buyUnit('umo-1')).toEqual({ applied: true });
      if (status) expect(status()).toBe(200);

      expect(row().body.finances.balance).toBe(START - PRICE);
      expect(rowUnits()).toEqual([BOUGHT]);
      expect(rowForceUnits()).toEqual([BOUGHT]);
      expect(row().body.unitMarket).toEqual([]);
      expect(rowTransactions()).toEqual(['tx-purchase-umo-1']);
      for (const state of [
        await replayed(live().id),
        entry.host.getState(),
        guest.at(-1)!,
      ]) {
        expect(state.balance).toBe(START - PRICE);
        expect(Object.keys(state.rosterUnits)).toEqual([BOUGHT]);
        expect(Object.values(state.forceUnits ?? {}).flat()).toEqual([BOUGHT]);
      }
      expect(await buyUnit('umo-1')).toMatchObject({ applied: false });
      expect(rowTransactions()).toEqual(['tx-purchase-umo-1']);
      expect(row().body.finances.balance).toBe(START - PRICE);
      expect(live().finances.balance.amount).toBe(START - PRICE);
      expect(roster().units.map(({ unitId }) => unitId)).toEqual([BOUGHT]);
    },
  );

  it('commits a sale: unit, force place and money, once', async () => {
    const { guest } = await hostSession();
    await buyUnit('umo-1');
    const quote = await quoteUnitSale(BOUGHT);
    if (quote.kind !== 'price') throw new Error(quote.reason);

    expect(await sellUnit(BOUGHT, quote.price)).toEqual({ applied: true });

    expect(row().body.finances.balance).toBe(START - PRICE + quote.price);
    expect(rowUnits()).toEqual([]);
    expect(rowForceUnits()).toEqual([]);
    expect(rowTransactions()).toEqual([
      'tx-purchase-umo-1',
      `tx-sale-${BOUGHT}`,
    ]);
    expect(guest.at(-1)!.balance).toBe(START - PRICE + quote.price);
    expect(guest.at(-1)!.rosterUnits).toEqual({});
    expect(await sellUnit(BOUGHT, quote.price)).toMatchObject({
      applied: false,
    });
    expect(rowTransactions()).toHaveLength(2);
  });

  it("commits the host's choice of the money: wreck gone, paid once", async () => {
    const { guest } = await hostSession();
    await buyUnit('umo-1');
    campaignStore()
      .getState()
      .updateCampaign({
        battleLossOffers: [
          {
            matchId: 'match-1',
            contractId: 'contract-1',
            unitId: BOUGHT,
            unitName: 'Locust LCT-1V',
            amount: 600_000,
          },
        ],
        unitCombatStates: {
          [BOUGHT]: {
            unitId: BOUGHT,
            currentArmorPerLocation: { CT: 0 },
            currentStructurePerLocation: { CT: 0 },
            destroyedLocations: ['CT'],
            destroyedComponents: [],
            heatEnd: 0,
            ammoRemaining: {},
            combatReady: false,
            lastCombatOutcomeId: 'match-1',
            lastUpdated: null,
          },
        },
      });
    expect((await save()).status).toBe('saved');
    expect(row().body.battleLossOffers).toHaveLength(1);

    expect(await chooseBattleLoss(BOUGHT, 'money')).toEqual({ applied: true });

    expect(row().body.finances.balance).toBe(START - PRICE + 600_000);
    expect(row().body.battleLossOffers).toEqual([]);
    expect(rowUnits()).toEqual([]);
    expect(rowForceUnits()).toEqual([]);
    expect(guest.at(-1)!.balance).toBe(START - PRICE + 600_000);
    expect(guest.at(-1)!.rosterUnits).toEqual({});
    expect(await chooseBattleLoss(BOUGHT, 'money')).toMatchObject({
      applied: false,
    });
    expect(rowTransactions()).toHaveLength(2);
  });

  it('takes a purchase back when the server refuses the save', async () => {
    const { guest, memberWire } = await hostSession();
    const before = row();
    storeCoopCampaignToken({
      matchId: MATCH,
      playerId: 'someone-else',
      wireToken: memberWire,
      displayName: 'Not the host',
    });

    expect(await buyUnit('umo-1')).toMatchObject({ applied: false });

    expect(row()).toEqual(before);
    expect(guest).toEqual([]);
    expect(live().finances.balance.amount).toBe(START);
    expect(live().unitMarket).toHaveLength(1);
    expect(roster().units).toEqual([]);
    expect(live().forces.get(live().rootForceId)?.unitIds).toEqual([]);
  });

  it.each([
    { status: 401, retry: false },
    { status: 401, retry: true },
    { status: 400, retry: false },
  ])(
    'keeps a purchase whole when another host edit saves it after a $status refusal (retry: $retry)',
    async ({ status, retry }) => {
      const { guest } = await hostSession();
      let edit: ReturnType<typeof rename> | undefined;
      let refusal = 0;
      if (retry) {
        skipPauses();
        fetchSpy.mockRejectedValueOnce(new TypeError('Failed to fetch'));
      }
      fetchSpy.mockImplementationOnce(async (input, init) => {
        // This save queues behind the purchase and still carries the unit.
        edit = rename();
        const reply =
          status === 401
            ? await routeCampaignFetch(input, { ...init, headers: {} })
            : { ok: false, status: 400 };
        refusal = reply.status;
        return reply;
      });

      const purchase = await buyUnit('umo-1');
      expect(await edit).toMatchObject({ committed: true });
      expect(refusal).toBe(status);
      expect(row().body.name).toBe('Later edit');
      expect(live().name).toBe('Later edit');
      expect(roster().units.map(({ unitId }) => unitId)).toEqual([BOUGHT]);
      expect(live().forces.get(live().rootForceId)?.unitIds).toEqual([BOUGHT]);
      expect(live().finances.balance.amount).toBe(START - PRICE);
      expect(Object.keys(guest.at(-1)!.rosterUnits)).toEqual([BOUGHT]);
      expect(guest.at(-1)?.balance).toBe(START - PRICE);
      expect(purchase).toMatchObject({
        applied: false,
        reason: expect.stringContaining('Check the save status'),
      });

      // The next ordinary save used to persist the charge without the unit.
      expect((await save()).status).toBe('saved');
      expect(rowUnits()).toEqual([BOUGHT]);
      expect(rowForceUnits()).toEqual([BOUGHT]);
      expect(rowTransactions()).toEqual(['tx-purchase-umo-1']);
      expect(row().body.finances.balance).toBe(START - PRICE);
    },
  );

  it('charges once when two tabs of the host buy one offer', async () => {
    await hostSession();
    const otherTab = takeTab();
    expect(await buyUnit('umo-1')).toEqual({ applied: true });

    otherTab();
    expect(await buyUnit('umo-1')).toMatchObject({ applied: false });

    expect(rowTransactions()).toEqual(['tx-purchase-umo-1']);
    expect(row().body.finances.balance).toBe(START - PRICE);
  });

  it('pays once when two tabs of the host sell one unit', async () => {
    await hostSession();
    await buyUnit('umo-1');
    const quote = await quoteUnitSale(BOUGHT);
    if (quote.kind !== 'price') throw new Error(quote.reason);
    const otherTab = takeTab();
    expect(await sellUnit(BOUGHT, quote.price)).toEqual({ applied: true });

    otherTab();
    expect(await sellUnit(BOUGHT, quote.price)).toMatchObject({
      applied: false,
    });

    expect(rowTransactions()).toHaveLength(2);
    expect(row().body.finances.balance).toBe(START - PRICE + quote.price);
  });

  it('does not sell a unit that is in a battle being fought', async () => {
    await hostSession();
    await buyUnit('umo-1');
    const quote = await quoteUnitSale(BOUGHT);
    if (quote.kind !== 'price') throw new Error(quote.reason);
    jest.spyOn(getDefaultMatchStore(), 'listMatches').mockResolvedValue([
      {
        coopMission: { sessionId: MATCH },
        unitBootstrap: [{ unitId: BOUGHT, side: 'player' }],
      },
    ] as never);

    expect(await sellUnit(BOUGHT, quote.price)).toEqual({
      applied: false,
      reason: 'A unit in a battle being fought cannot leave the company.',
    });

    expect(rowUnits()).toEqual([BOUGHT]);
    expect(rowTransactions()).toEqual(['tx-purchase-umo-1']);
    expect(roster().units).toHaveLength(1);
    expect(live().finances.balance.amount).toBe(START - PRICE);
  });

  /** The bought unit, and an overdue loan it is enough for. */
  async function overdueLoan(): Promise<void> {
    await buyUnit('umo-1');
    void campaignStore()
      .getState()
      .updateCampaign({
        unitMaxStates: {
          [BOUGHT]: {
            unitId: BOUGHT,
            maxArmorPerLocation: {},
            maxStructurePerLocation: {},
            maxAmmoPerBin: {},
            newPrice: { cBills: 1_512_400 },
          },
        } as never,
        loans: [
          {
            id: 'loan-1',
            principal: 1_000_000,
            interestRate: 0.1,
            termDays: 100,
            // More than the company has left.
            dailyRepayment: START,
            remainingBalance: 2 * START,
            takenOnDate: '3025-01-01',
            status: 'active',
            overdue: true,
            collateral: 100_000,
          },
        ],
      } as Partial<ICampaignWithCommand>);
    expect((await save()).status).toBe('saved');
  }
  const HAND_OVER = { unitIds: [BOUGHT], parts: [] };

  it('hands a unit over for an overdue loan, for the guests too, once', async () => {
    const { guest } = await hostSession();
    await overdueLoan();
    const otherTab = takeTab();

    expect(await defaultOnLoan('loan-1', HAND_OVER)).toEqual({ applied: true });

    expect(rowUnits()).toEqual([]);
    expect(rowForceUnits()).toEqual([]);
    expect(row().body.loans?.[0].status).toBe('defaulted');
    expect(row().body.finances.balance).toBe(START - PRICE);
    expect(guest.at(-1)!.rosterUnits).toEqual({});
    expect(guest.at(-1)!.balance).toBe(START - PRICE);

    // Another tab of the host still shows the loan as open.
    otherTab();
    expect(await defaultOnLoan('loan-1')).toMatchObject({ applied: false });
    expect(row().body.loans?.[0]).not.toHaveProperty('collateralRefused');
  });

  it('does not hand over a unit that is in a battle being fought', async () => {
    await hostSession();
    await overdueLoan();
    jest.spyOn(getDefaultMatchStore(), 'listMatches').mockResolvedValue([
      {
        coopMission: { sessionId: MATCH },
        unitBootstrap: [{ unitId: BOUGHT, side: 'player' }],
      },
    ] as never);

    expect(await defaultOnLoan('loan-1', HAND_OVER)).toEqual({
      applied: false,
      reason: 'A unit in a battle being fought cannot leave the company.',
    });
    expect(rowUnits()).toEqual([BOUGHT]);
    expect(row().body.loans?.[0].status).toBe('active');
    expect(roster().units).toHaveLength(1);
    expect(live().loans?.[0].status).toBe('active');
  });

  it('does not correct a unit that is in a battle being fought', async () => {
    await hostSession();
    await buyUnit('umo-1');
    void campaignStore()
      .getState()
      .updateCampaign({
        unitCombatStates: {
          [BOUGHT]: {
            ...createInitialCombatState({
              unitId: BOUGHT,
              armorPerLocation: { center_torso: 4 },
              structurePerLocation: { center_torso: 6 },
              ammoPerBin: {},
            }),
            combatReady: false,
          },
        },
      });
    await save();
    const before = row();
    const isReady = () =>
      row().body.unitCombatStates?.[BOUGHT]?.combatReady ?? null;
    const matches = jest
      .spyOn(getDefaultMatchStore(), 'listMatches')
      .mockResolvedValue([
        {
          coopMission: { sessionId: MATCH },
          unitBootstrap: [{ unitId: BOUGHT, side: 'player' }],
        },
      ] as never);
    render(<GmLedgerPage />);
    previewCorrection('unit-condition');
    fireEvent.click(await screen.findByTestId('gm-ledger-approve-btn'));

    expect(
      await screen.findByText(/This unit is in a battle being fought/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Approved and applied/)).toBeNull();
    expect(row()).toEqual(before);
    expect(live().unitCombatStates[BOUGHT].combatReady).toBe(false);
    expect(live().gmInterventionEvents ?? []).toEqual([]);

    // The battle is over: the same correction stands.
    matches.mockResolvedValue([]);
    previewCorrection('unit-condition');
    fireEvent.click(screen.getByTestId('gm-ledger-approve-btn'));
    await waitFor(() => expect(isReady()).toBe(true));
    expect(await screen.findByText(/Approved and applied/)).toBeInTheDocument();
  });

  it('saves a contract offer the host declines, for the guests too', async () => {
    const [offer] = SAMPLE_OFFERS;
    await hostSession();
    void campaignStore()
      .getState()
      .updateCampaign({
        contractMarket: { offers: SAMPLE_OFFERS, declinedOfferIds: [] },
      } as Partial<ICampaignWithCommand>);
    useCampaignPersistenceStore.getState().markDirty();
    render(<ContractMarketPage />);
    fireEvent.click(screen.getByTestId(`offer-decline-${offer.id}`));
    await waitFor(() =>
      expect(row().body.contractMarket?.declinedOfferIds).toEqual([offer.id]),
    );
    // The offer stands until the answer to the save is back on the page.
    await waitFor(() =>
      expect(screen.queryByTestId(`offer-card-${offer.id}`)).toBeNull(),
    );
  });

  it('saves negotiated terms before the campaign host signs the contract', async () => {
    await hostSession();
    const [rolled] = generateAtBContracts(live());
    // The roll may lock a term; this offer leaves every term open.
    const { locked: _, ...terms } = rolled.terms!;
    const offer = { ...rolled, terms };
    void campaignStore()
      .getState()
      .updateCampaign({
        contractMarket: { offers: [offer], declinedOfferIds: [] },
      } as Partial<ICampaignWithCommand>);
    useCampaignPersistenceStore.getState().markDirty();
    await save();
    const agreed = moveTerm(
      offer.terms,
      offer.terms.agreed,
      'pay',
      -1,
    ) as IContractTermSteps;
    expect(await agreeContractTerms(offer.id, agreed)).toEqual({
      applied: true,
    });
    let signedOver: unknown;
    const transport = {
      matchId: MATCH,
      role: 'host',
      onFrame: () => () => {},
      onError: () => () => {},
      close: () => {},
      sendHostIntent: () => {
        signedOver = row().body.contractMarket?.offers[0].terms?.agreed;
      },
    } as unknown as ICampaignSyncTransport;
    registerCampaignSyncTransport(transport);
    render(<ContractMarketPage />);
    fireEvent.click(screen.getByTestId(`offer-accept-${offer.id}`));
    await waitFor(() => expect(signedOver).toEqual(agreed));
    _resetCampaignSyncTransportsForTest();
  });

  it("refuses a guest's own save of a purchase", async () => {
    const { guest, memberWire } = await hostSession();
    const before = row();
    const forged = {
      envelope: {
        ...before,
        version: before.version + 1,
        body: { ...before.body, unitMarket: [] },
      },
      baseVersion: before.version,
    };

    expect(
      (await callId('PUT', before.campaignId, forged, memberWire)).status,
    ).toBe(409);
    expect((await callId('PUT', before.campaignId, forged)).status).toBe(401);
    expect(row()).toEqual(before);
    expect(guest).toEqual([]);
  });

  it("re-reads an open guest page when the host's state changes", async () => {
    const { hostWire } = await hostSession();
    const before = row();
    resetCampaignStore();
    roster().reset();
    useCampaignPersistenceStore.getState().reset();
    campaignStore().getState().createGuestMirrorCampaign(MATCH, {
      campaignId: before.campaignId,
      campaignName: 'Co-op Trade',
      factionId: 'mercenary',
      roomCode: ROOM,
    });
    await useCampaignPersistenceStore
      .getState()
      .loadCampaign(before.campaignId);
    render(<UnitMarketPage />);
    expect(screen.getByTestId('buy-unit-umo-1')).toBeInTheDocument();

    const traded = await callId(
      'PUT',
      before.campaignId,
      {
        envelope: {
          ...before,
          version: before.version + 1,
          body: { ...before.body, unitMarket: [] },
        },
        baseVersion: before.version,
      },
      hostWire,
    );
    expect(traded.status).toBe(200);
    act(() =>
      useCampaignMirrorStore.setState({
        campaign: authoritativeStateFromSerializedCampaign(row()),
      }),
    );

    await waitFor(() =>
      expect(screen.queryByTestId('buy-unit-umo-1')).not.toBeInTheDocument(),
    );
  });

  it.each(['2781-01-01', '3131-01-01'])(
    'gives a guest the dates of a campaign begun on %s',
    async (start) => {
      await hostSession(start);
      const { campaignId } = row();
      const state = authoritativeStateFromSerializedCampaign(row());
      resetCampaignStore();
      roster().reset();
      useCampaignPersistenceStore.getState().reset();
      campaignStore().getState().createGuestMirrorCampaign(MATCH, {
        campaignId,
        campaignName: 'Co-op Trade',
        factionId: 'mercenary',
        roomCode: ROOM,
        authoritativeState: state,
      });
      await useCampaignPersistenceStore.getState().loadCampaign(campaignId);
      expect(live().campaignStartDate).toEqual(campaignDateFrom(start));
      expect(live().currentDate).toEqual(
        campaignDateFrom(start.replace(/1$/, '2')),
      );
      // A day the host ends later reaches the guest as a count of days.
      const later = projectAuthoritativeStateOntoCampaign(live(), campaignId, {
        ...state,
        day: state.day + 9,
      })!;
      expect(later.currentDate).toEqual(
        campaignDateFrom(start.replace('01-01', '01-11')),
      );
    },
  );

  it('shows a guest the offers, read-only, and the result of the trade', async () => {
    await hostSession();
    const hostTab = takeTab();
    const campaignId = live().id;
    const joinAsGuest = async (): Promise<void> => {
      resetCampaignStore();
      roster().reset();
      useCampaignPersistenceStore.getState().reset();
      campaignStore().getState().createGuestMirrorCampaign(MATCH, {
        campaignId,
        campaignName: 'Co-op Trade',
        factionId: 'mercenary',
        roomCode: ROOM,
      });
      await useCampaignPersistenceStore.getState().loadCampaign(campaignId);
      expect(live().coopSession?.mode).toBe('guest');
    };

    await joinAsGuest();
    const offers = render(<UnitMarketPage />);
    expect(screen.getByTestId('buy-unit-umo-1')).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent(
      COOP_GUEST_TRADE_REFUSAL,
    );
    offers.unmount();
    const hiring = render(<HiringPage />);
    expect(
      screen.getByTestId(`candidate-hire-${SAMPLE_CANDIDATES[0].id}`),
    ).toBeDisabled();
    hiring.unmount();
    expect(await buyUnit('umo-1')).toMatchObject({
      applied: false,
      reason: COOP_GUEST_TRADE_REFUSAL,
    });

    hostTab();
    expect(await buyUnit('umo-1')).toEqual({ applied: true });
    await joinAsGuest();
    render(<UnitMarketPage />);

    expect(screen.queryByTestId('buy-unit-umo-1')).not.toBeInTheDocument();
    expect(screen.getByTestId(`owned-unit-${BOUGHT}`)).toBeInTheDocument();
    // Selling is the host's: a guest is not offered the button.
    expect(
      screen.queryByTestId(`price-unit-${BOUGHT}`),
    ).not.toBeInTheDocument();
    expect(live().finances.balance.amount).toBe(START - PRICE);
  });
});
