/**
 * Buying and selling a unit on the Unit Market page, through the live campaign
 * and roster stores. We mock the shell, saves and server-stored roster design.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import fs from 'node:fs';
import path from 'node:path';

import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IUnitCombatState } from '@/types/campaign/UnitCombatState';

import { fetchAssignedDesign } from '@/lib/campaign/fetchAssignedDesign';
import { purchaseUnit } from '@/lib/campaign/markets/unitMarket';
import { BattleLossOffers } from '@/pages-modules/gameplay/campaigns/dashboard/BattleLossOffers';
import UnitMarketPage from '@/pages/gameplay/campaigns/[id]/unit-market';
import { getEquipmentLoader } from '@/services/equipment/EquipmentLoaderService';
import { acknowledgeTradeSave } from '@/stores/campaign/__tests__/acknowledgeTradeSave.test-helpers';
import { chooseBattleLoss } from '@/stores/campaign/battleLossActions';
import { campaignDayFor } from '@/stores/campaign/campaignDayActivity';
import { CAMPAIGN_LEFT } from '@/stores/campaign/campaignVisit';
import { defaultOnLoan } from '@/stores/campaign/loanDefaultActions';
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
import { createCampaign } from '@/types/campaign/Campaign';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import {
  UnitMarketRarity,
  UnitMarketType,
} from '@/types/campaign/markets/marketTypes';
import { Money } from '@/types/campaign/Money';
import { PartQuality } from '@/types/campaign/quality/PartQuality';

jest.mock('@/lib/campaign/fetchAssignedDesign', () => ({
  fetchAssignedDesign: jest.fn(),
}));
jest.mock('@/pages-modules/gameplay/campaigns/campaignPageShell', () =>
  jest
    .requireActual('./campaignPageShell.test-helpers')
    .campaignPageShellMock(),
);

const LOCUST_PRICE = 1_512_400;
const START = 5_000_000;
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
const inForces = () =>
  Array.from(live().forces.values()).flatMap(({ unitIds }) => unitIds);
let save: jest.SpyInstance;

function seed(updates: Partial<ICampaignWithCommand> = {}): void {
  const store = campaignStore();
  const id = store.getState().createCampaign('Trade', 'mercenary');
  roster().initRoster(id);
  store.getState().updateCampaign({
    currentDate: new Date('3025-01-02T00:00:00.000Z'),
    finances: { transactions: [], balance: new Money(START) },
    unitMarket: [
      {
        id: 'umo-1',
        unitId: 'locust-lct-1v',
        unitName: 'Locust LCT-1V',
        rarity: UnitMarketRarity.UNCOMMON,
        marketType: UnitMarketType.OPEN,
        quality: 'C',
        pricePercent: 110,
        baseCost: LOCUST_PRICE,
        expirationDate: '3025-01-31',
      },
    ],
    ...updates,
  } as Partial<ICampaignWithCommand>);
}

/** Put a Locust with a pilot in the root force. */
function own(updates: Partial<ICampaignWithCommand> = {}): void {
  seed({ unitMarket: [] });
  const root = live().forces.get(live().rootForceId)!;
  campaignStore()
    .getState()
    .getForcesStore()!
    .getState()
    .addForce({ ...root, unitIds: ['unit-1'] });
  const force = campaignStore()
    .getState()
    .getForcesStore()!
    .getState()
    .getForce(root.id)!;
  campaignStore()
    .getState()
    .updateCampaign({ forces: new Map([[root.id, force]]), ...updates });
  roster().addUnit({
    unitId: 'unit-1',
    unitRef: 'locust-lct-1v',
    unitSource: 'canonical',
    unitName: 'Locust LCT-1V',
    chassisVariant: 'LCT-1V',
    readiness: 'Ready',
  });
  roster().addPilot({
    pilotId: 'pilot-1',
    pilotName: 'Ace',
  } as ICampaignRosterEntry);
  roster().assignPilot('unit-1', 'pilot-1');
}

const damage = (updates: Partial<IUnitCombatState>): IUnitCombatState => ({
  unitId: 'unit-1',
  currentArmorPerLocation: { CT: 1 },
  currentStructurePerLocation: { CT: 6 },
  destroyedLocations: [],
  destroyedComponents: [],
  heatEnd: 0,
  ammoRemaining: {},
  combatReady: true,
  lastCombatOutcomeId: null,
  lastUpdated: null,
  ...updates,
});

beforeAll(async () => {
  // The browser gets the price list from the server's public folder.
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
beforeEach(() => {
  resetCampaignStore();
  roster().reset();
  useCampaignPersistenceStore.getState().reset();
  save = jest
    .spyOn(useCampaignPersistenceStore.getState(), 'saveCampaign')
    .mockImplementation(acknowledgeTradeSave);
  jest.mocked(fetchAssignedDesign).mockResolvedValue({
    kind: 'bound',
    unitSource: 'canonical',
    design: DESIGN as never,
    digest: 'a'.repeat(64),
  });
});
afterEach(() => jest.restoreAllMocks());

async function finishAfterSwitch(
  trade: () => Promise<{ readonly applied: boolean }>,
  event: string,
) {
  const first = live();
  const other = createCampaign('Other', 'mercenary');
  const store = campaignStore();
  store.setState({ activityLog: [] });
  useCampaignPersistenceStore.setState({ dirty: false });
  save.mockImplementationOnce(async () => {
    store.getState().switchCampaign(other);
    return { status: 'saved' };
  });

  expect(await trade()).toMatchObject({ applied: true });
  expect(live().id).toBe(other.id);
  expect(store.getState().activityLog).toMatchObject([
    {
      campaignId: first.id,
      campaignDate: first.currentDate.toISOString().slice(0, 10),
      campaignDay: campaignDayFor(first),
      payload: { dayEventType: event },
    },
  ]);
}

it('logs a late purchase in the original campaign', async () => {
  seed();
  await finishAfterSwitch(() => buyUnit('umo-1'), 'purchase');
});

it('logs a late order for a future delivery in the original campaign', async () => {
  seed();
  campaignStore()
    .getState()
    .updateCampaign({
      options: { ...live().options, instantUnitMarketDelivery: false },
      unitMarket: [{ ...live().unitMarket![0], transitDays: 4 }],
    } as Partial<ICampaignWithCommand>);
  await finishAfterSwitch(() => buyUnit('umo-1'), 'purchase');
});

it('logs a late black market swindle in the original campaign', async () => {
  const { id } = blackMarket(true);
  await finishAfterSwitch(() => buyUnit(id), 'purchase');
});

it('logs a late sale in the original campaign', async () => {
  own({ unitCombatStates: { 'unit-1': damage({}) } });
  await finishAfterSwitch(() => sellUnit('unit-1', LOCUST_PRICE / 2), 'sale');
});

it('logs a late loan default in the original campaign', async () => {
  seed({
    loans: [
      {
        id: 'overdue',
        principal: START * 10,
        interestRate: 0.1,
        termDays: 2,
        dailyRepayment: START * 5,
        remainingBalance: START * 10,
        takenOnDate: '3025-01-01',
        status: 'active',
        overdue: true,
      },
    ],
  });
  await finishAfterSwitch(() => defaultOnLoan('overdue'), 'loan-default');
});

it('keeps one entry per campaign when a late trade has the same ID', async () => {
  seed();
  const first = live();
  const other = createCampaign('Other', 'mercenary');
  const store = campaignStore();
  store.setState({ activityLog: [] });
  useCampaignPersistenceStore.setState({ dirty: false });
  save.mockImplementationOnce(async () => {
    store.getState().switchCampaign(other);
    const entry = {
      id: 'act-unit-purchase-bought-umo-1',
      category: 'acquisitions',
      timestamp: new Date().toISOString(),
      campaignDay: 0,
      message: 'Other purchase',
      payload: {
        event: 'day-event',
        dayEventType: 'purchase',
        severity: 'info',
      },
    } as const;
    store.getState().appendActivityLogEntry(entry, entry);
    return { status: 'saved' };
  });

  expect(await buyUnit('umo-1')).toMatchObject({ applied: true });
  expect(store.getState().activityLog).toMatchObject([
    { campaignId: other.id, message: 'Other purchase' },
    { campaignId: first.id, message: 'Bought Locust LCT-1V' },
  ]);
});

it('buys an offered unit once: paid, on the roster, in the force, in its quality', async () => {
  seed();
  render(<UnitMarketPage />);
  expect(screen.getByText(/1,663,640/)).toHaveTextContent('110% of new');
  await userEvent.dblClick(screen.getByTestId('buy-unit-umo-1'));
  await screen.findByTestId('owned-unit-bought-umo-1');

  expect(live().finances.balance.amount).toBe(START - 1_663_640);
  expect(live().finances.transactions).toHaveLength(1);
  expect(live().unitMarket).toEqual([]);
  expect(inForces()).toEqual(['bought-umo-1']);
  expect(roster().units).toEqual([
    expect.objectContaining({
      unitId: 'bought-umo-1',
      unitRef: 'locust-lct-1v',
      unitSource: 'canonical',
      unitName: 'Locust LCT-1V',
      chassisVariant: 'LCT-1V',
    }),
  ]);
  expect(live().unitMaintenance?.['bought-umo-1'].quality).toBe(PartQuality.C);
  expect(campaignStore().getState().activityLog.at(-1)?.message).toBe(
    'Bought Locust LCT-1V',
  );
  expect(save).toHaveBeenCalled();
});

it('takes a purchase back when it cannot be saved', async () => {
  seed();
  save.mockResolvedValue({ status: 'error', errorMessage: 'No connection' });
  render(<UnitMarketPage />);
  await userEvent.click(screen.getByTestId('buy-unit-umo-1'));
  expect(await screen.findByTestId('action-error')).toHaveTextContent(
    'No connection',
  );
  expect(live().finances.balance.amount).toBe(START);
  expect(live().unitMarket).toHaveLength(1);
  expect(roster().units).toEqual([]);
  expect(inForces()).toEqual([]);
});

/** Put a black market Locust on sale whose seller cheats, or does not. */
function blackMarket(cheats: boolean): { id: string; lost: number } {
  seed();
  const [open] = live().unitMarket!;
  for (let n = 0; n < 100; n++) {
    const offer = {
      ...open,
      id: `umo-${n}`,
      marketType: UnitMarketType.BLACK_MARKET,
    };
    const tried = purchaseUnit(
      { ...live(), unitMarket: [offer] } as ICampaignWithCommand,
      offer.id,
      [offer],
    );
    if (!!tried.swindled !== cheats) continue;
    campaignStore()
      .getState()
      .updateCampaign({ unitMarket: [offer] } as Partial<ICampaignWithCommand>);
    return { id: offer.id, lost: tried.cost! };
  }
  throw new Error('no such offer');
}

it('warns before a black market purchase and says after that the seller cheated', async () => {
  const { id, lost } = blackMarket(true);
  render(<UnitMarketPage />);
  expect(screen.getByTestId(`unit-offer-${id}`)).toHaveTextContent(
    'Risk: the seller may cheat and deliver nothing.',
  );
  await userEvent.click(screen.getByTestId(`buy-unit-${id}`));
  await userEvent.click(screen.getByTestId('buy-black-market'));
  expect(await screen.findByTestId('unit-swindle')).toHaveTextContent(
    `Swindled. ${new Money(lost).format()} paid for Locust LCT-1V, and no unit was delivered.`,
  );
  expect(live().finances.balance.amount).toBe(START - lost);
  expect(live().unitMarket).toEqual([]);
  expect(roster().units).toEqual([]);
  expect(inForces()).toEqual([]);
  expect(campaignStore().getState().activityLog.at(-1)?.message).toBe(
    'Swindled: Locust LCT-1V, no unit delivered',
  );
  expect(save).toHaveBeenCalled();
});

it('buys nothing on the black market until the risk is accepted', async () => {
  const { id } = blackMarket(false);
  render(<UnitMarketPage />);
  await userEvent.click(screen.getByTestId(`buy-unit-${id}`));
  const question = screen.getByRole('dialog', {
    name: 'Buy on the Black Market?',
  });
  expect(question).toHaveTextContent(
    'Locust LCT-1V costs 1,663,640 C-bills. One seller in three cheats: no unit arrives, and all or half of the price is lost.',
  );
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(live().finances.balance.amount).toBe(START);
  expect(live().unitMarket).toHaveLength(1);
});

it('speaks of no lost price where units cost nothing', async () => {
  const { id } = blackMarket(false);
  campaignStore()
    .getState()
    .updateCampaign({ options: { ...live().options, payForUnits: false } });
  render(<UnitMarketPage />);
  await userEvent.click(screen.getByRole('switch', { name: 'Affordable' }));
  await userEvent.click(screen.getByTestId(`buy-unit-${id}`));
  const question = screen.getByRole('dialog');
  expect(question).toHaveTextContent(
    'Locust LCT-1V costs nothing in this campaign. One seller in three cheats: no unit arrives.',
  );
  expect(question).not.toHaveTextContent('lost');
});

it('delivers a black market unit whose seller does not cheat', async () => {
  const { id } = blackMarket(false);
  render(<UnitMarketPage />);
  await userEvent.click(screen.getByTestId(`buy-unit-${id}`));
  await userEvent.click(screen.getByTestId('buy-black-market'));
  await screen.findByTestId(`owned-unit-bought-${id}`);
  expect(screen.queryByTestId('unit-swindle')).toBeNull();
  expect(live().finances.balance.amount).toBe(START - 1_663_640);
});

it('does not sell what the campaign cannot pay for', () => {
  seed({ finances: { transactions: [], balance: new Money(1) } });
  render(<UnitMarketPage />);
  expect(screen.getByTestId('buy-unit-umo-1')).toBeDisabled();
});

it('sells a unit for its used price, once, and leaves nothing of it behind', async () => {
  own({ unitCombatStates: { 'unit-1': damage({}) } });
  render(<UnitMarketPage />);
  await userEvent.click(screen.getByTestId('price-unit-unit-1'));
  const sell = await screen.findByTestId('sell-unit-unit-1');
  expect(sell).toHaveTextContent('756,200');
  await userEvent.dblClick(sell);
  await waitFor(() => expect(roster().units).toEqual([]));

  expect(live().finances.balance.amount).toBe(START + LOCUST_PRICE / 2);
  expect(live().finances.transactions).toHaveLength(1);
  expect(inForces()).toEqual([]);
  expect(live().unitCombatStates).toEqual({});
  expect(roster().pilots[0].assignedUnitId).toBeUndefined();
  expect(await sellUnit('unit-1', LOCUST_PRICE / 2)).toMatchObject({
    applied: false,
  });
  expect(live().finances.transactions).toHaveLength(1);
});

it.each([
  ['another campaign is open', false],
  ['it was opened again after another one', true],
])(
  'sells nothing when the campaign was left during the pricing and %s',
  async (_when, back) => {
    own();
    const mine = live();
    let answer!: () => void;
    const bound = await fetchAssignedDesign('', { unitId: '' });
    jest.mocked(fetchAssignedDesign).mockReturnValueOnce(
      new Promise((resolve) => {
        answer = () => resolve(bound);
      }),
    );
    const sale = sellUnit('unit-1', LOCUST_PRICE / 2);
    const store = campaignStore();
    store.setState({ campaign: { ...mine, id: 'another' } });
    if (back) store.setState({ campaign: mine });
    answer();

    expect(await sale).toEqual({ applied: false, reason: CAMPAIGN_LEFT });
    expect(live().finances.balance.amount).toBe(START);
    expect(roster().units).toHaveLength(1);
  },
);

it.each([
  ['good quality', { quality: PartQuality.E }, {}, {}, 0.7],
  ['the worst quality', { quality: PartQuality.A }, {}, {}, 0.1],
  [
    'a destroyed component',
    { quality: PartQuality.D },
    { destroyedComponents: [{}] as never },
    {},
    0.5 * 0.33,
  ],
  [
    'other price settings',
    { quality: PartQuality.D },
    { combatReady: false, wreckRecovered: true },
    { usedPriceQualityD: 0.4, damagedEquipmentMultiplier: 0.5 },
    0.4 * 0.5,
  ],
  [
    'a wreck nobody can repair',
    { quality: PartQuality.D },
    { combatReady: false },
    { unrepairablePartsValueMultiplier: 0.2 },
    0.5 * 0.2,
  ],
])('with %s', async (_what, kept, state, options, share) => {
  own({
    unitCombatStates: { 'unit-1': damage(state as Partial<IUnitCombatState>) },
    unitMaintenance: { 'unit-1': { ...kept, cycleDays: 0 } },
  });
  campaignStore()
    .getState()
    .updateCampaign({ options: { ...live().options, ...options } });
  expect(await sellUnit('unit-1', Math.round(LOCUST_PRICE * share))).toEqual({
    applied: true,
  });
});

it('disables selling and says why when the campaign sells no units', () => {
  own();
  campaignStore()
    .getState()
    .updateCampaign({ options: { ...live().options, sellUnits: false } });
  render(<UnitMarketPage />);
  expect(screen.getByTestId('price-unit-unit-1')).toBeDisabled();
  expect(screen.getByTestId('owned-unit-unit-1')).toHaveTextContent(
    "Selling units is off in this campaign's options.",
  );
});

it('multiplies the used price with the Clan and the mixed technology price', async () => {
  const price = async (techBase: string) => {
    jest.mocked(fetchAssignedDesign).mockResolvedValue({
      kind: 'bound',
      unitSource: 'canonical',
      design: { ...DESIGN, techBase } as never,
      digest: 'a'.repeat(64),
    });
    const quote = await quoteUnitSale('unit-1');
    if (quote.kind !== 'price') throw new Error(quote.reason);
    return quote.price / quote.newPrice;
  };
  own();
  campaignStore()
    .getState()
    .updateCampaign({
      options: {
        ...live().options,
        clanUnitPriceMultiplier: 2,
        mixedTechUnitPriceMultiplier: 1.5,
      },
    });
  expect(await price('CLAN')).toBeCloseTo(0.5 * 2, 5);
  expect(await price('MIXED')).toBeCloseTo(0.5 * 1.5, 5);
});

it('does not sell a unit in refit', async () => {
  own({
    refitOrders: [{ unitId: 'unit-1', status: 'in-progress' }] as never,
  });
  render(<UnitMarketPage />);
  await userEvent.click(screen.getByTestId('price-unit-unit-1'));
  expect(await screen.findByTestId('action-error')).toHaveTextContent(
    'Cancel the refit of this unit first.',
  );
  expect(roster().units).toHaveLength(1);
});

describe('a wreck the employer offers money for', () => {
  const OFFER = {
    matchId: 'match-1',
    contractId: 'contract-1',
    unitId: 'unit-1',
    unitName: 'Locust LCT-1V',
    amount: 604_960,
  };
  const CHOOSE_FIRST =
    'Choose first on the campaign page: take the employer’s money or keep the wreck.';
  /** Left on a lost field with a leg gone: written off, its frame whole. */
  function lose(): void {
    own({
      battleLossOffers: [OFFER],
      unitCombatStates: {
        'unit-1': damage({
          combatReady: false,
          currentStructurePerLocation: { CT: 6, LL: 0 },
          destroyedLocations: ['LL'],
          lastCombatOutcomeId: 'match-1',
        }),
      },
      unitMaxStates: {
        'unit-1': {
          unitId: 'unit-1',
          maxArmorPerLocation: { CT: 1 },
          maxStructurePerLocation: { CT: 6, LL: 4 },
          maxAmmoPerBin: {},
        },
      },
    });
  }
  const show = () =>
    render(<BattleLossOffers campaign={live()} isAdvancing={false} />);

  it.each(['money', 'wreck'] as const)(
    'logs a late wreck choice in the original campaign (%s)',
    async (choice) => {
      lose();
      await finishAfterSwitch(
        () => chooseBattleLoss('unit-1', choice),
        choice === 'money' ? 'wreck-paid' : 'wreck-kept',
      );
    },
  );

  it('is not for sale before the choice', async () => {
    lose();
    expect(await sellUnit('unit-1', 1)).toEqual({
      applied: false,
      reason: CHOOSE_FIRST,
    });
    expect(live().finances.balance.amount).toBe(START);
  });

  it('takes the money once: the wreck leaves, the pilot stays', async () => {
    lose();
    show();
    expect(screen.getByTestId('battle-loss-offers')).toHaveTextContent(
      'Locust LCT-1V: 604,960 C-bills',
    );
    await userEvent.dblClick(
      screen.getByRole('button', { name: 'Take the Money for Locust LCT-1V' }),
    );
    await waitFor(() => expect(roster().units).toEqual([]));
    expect(live().finances.balance.amount).toBe(START + 604_960);
    expect(live().finances.transactions.map(({ id }) => id)).toEqual([
      'tx-battle-loss-match-1-unit-1',
    ]);
    expect(live().battleLossOffers).toEqual([]);
    expect(live().unitCombatStates).toEqual({});
    expect(inForces()).toEqual([]);
    expect(roster().pilots).toHaveLength(1);
    expect(roster().pilots[0].assignedUnitId).toBeUndefined();
    expect(campaignStore().getState().activityLog.at(-1)?.message).toBe(
      'Received 604,960 C-bills for the wreck of Locust LCT-1V',
    );
    expect(save).toHaveBeenCalled();
  });

  it('keeps the wreck unpaid: it can be repaired and sold', async () => {
    lose();
    show();
    await userEvent.click(
      screen.getByRole('button', { name: 'Keep the Wreck of Locust LCT-1V' }),
    );
    await waitFor(() => expect(live().battleLossOffers).toEqual([]));
    expect(live().finances.transactions).toEqual([]);
    expect(live().repairQueue).toEqual([
      expect.objectContaining({ kind: 'structure', location: 'LL' }),
    ]);
    expect(campaignStore().getState().activityLog.at(-1)?.message).toBe(
      'Kept the wreck of Locust LCT-1V instead of 604,960 C-bills',
    );
    expect(
      await sellUnit('unit-1', Math.round(LOCUST_PRICE * 0.5 * 0.33)),
    ).toEqual({ applied: true });
  });

  it('goes back to the open offer when the choice cannot be saved', async () => {
    lose();
    save.mockResolvedValue({ status: 'error', errorMessage: 'No connection' });
    show();
    await userEvent.click(screen.getByRole('button', { name: /^Take/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No connection');
    expect(live().battleLossOffers).toEqual([OFFER]);
    expect(live().finances.balance.amount).toBe(START);
    expect(roster().units).toHaveLength(1);
  });

  it('cannot be sold when an older save shows it was paid for', async () => {
    lose();
    campaignStore()
      .getState()
      .updateCampaign({
        battleLossOffers: undefined,
        finances: {
          balance: new Money(START),
          transactions: [
            {
              id: 'tx-battle-loss-match-1-unit-1',
              type: TransactionType.BattleLossCompensation,
              amount: new Money(5),
              date: live().currentDate,
              description: 'Battle loss compensation for Locust LCT-1V',
            },
          ],
        },
      });
    expect(await sellUnit('unit-1', 1)).toEqual({
      applied: false,
      reason:
        'The employer paid for this wreck, so it is no longer yours to sell or refit.',
    });
    expect(live().finances.balance.amount).toBe(START);
  });

  it('shows a guest the offer without the choice', () => {
    lose();
    campaignStore()
      .getState()
      .updateCampaign({
        coopSession: { mode: 'guest', roomCode: 'ABC234' } as never,
      });
    show();
    expect(screen.getByRole('button', { name: /^Take/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /^Keep/ })).toBeDisabled();
    expect(
      screen.getByText(
        'Only the host chooses between the money and the wreck.',
      ),
    ).toBeVisible();
  });
});
