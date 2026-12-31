/**
 * A salvaged wreck is taken once: after it left the company it cannot be taken
 * again. The stores, the save route and SQLite are the real ones; only the
 * design lookups are replaced.
 */
import fs from 'node:fs';
import path from 'node:path';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type {
  ISalvageAllocation,
  ISalvageCandidate,
} from '@/types/campaign/Salvage';

import { useTempCampaignDatabase as registerTempCampaignDatabase } from '@/__tests__/api/campaigns/campaignJournalEffectsFixture';
import { selectSalvageBay } from '@/lib/campaign/bays/campaignBaySelectors';
import { fetchAssignedDesign } from '@/lib/campaign/fetchAssignedDesign';
import { unitSaleId } from '@/lib/campaign/markets/unitSale';
import { prepareSalvageUnitRecovery } from '@/lib/campaign/salvage/salvageUnitRecovery';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { getEquipmentLoader } from '@/services/equipment/EquipmentLoaderService';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { mapRawIndexEntry } from '@/services/units/unitIndexMapper';
import { chooseBattleLoss } from '@/stores/campaign/battleLossActions';
import { setSalvageItemStatus } from '@/stores/campaign/campaignBayActions';
import { defaultOnLoan } from '@/stores/campaign/loanDefaultActions';
import { quoteUnitSale, sellUnit } from '@/stores/campaign/unitMarketActions';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { Money } from '@/types/campaign/Money';
import { DamageLevel } from '@/types/campaign/Salvage';
import {
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import atlas from '../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import { send } from './campaignRouteFetch.test-helpers';

jest.mock('@/lib/campaign/fetchAssignedDesign', () => ({
  fetchAssignedDesign: jest.fn(),
}));

registerTempCampaignDatabase('mekstation-salvaged-wreck-leaves-');

const WRECK = 'opponent-1-atlas-as7-d';
const TAKEN = { applied: false, reason: 'This salvage was already taken.' };
const persistence = () => useCampaignPersistenceStore.getState();
const roster = () => useCampaignRosterStore.getState();
const live = (): ICampaignWithCommand => campaignStore().getState().campaign!;
const change = (updates: Partial<ICampaignWithCommand>) =>
  void campaignStore().getState().updateCampaign(updates);
const accept = (unitId = WRECK) => setSalvageItemStatus(unitId, 'accepted');
const bay = () => selectSalvageBay(live()).map(({ status }) => status);
const stored = () =>
  Object.values(live().salvageAllocations!).map(
    ({ mercenaryAward }) => mercenaryAward.candidates[0].status,
  );
const owned = () => ({
  roster: roster().units.map(({ unitId }) => unitId),
  forces: Array.from(live().forces.values()).flatMap(({ unitIds }) => unitIds),
});
const ledger = () => live().finances.transactions.map(({ id }) => id);
const originalFetch = global.fetch;

/** What a battle awarded the company: one crippled Atlas. */
function award(battleId: string, unitId = WRECK): ISalvageAllocation {
  const candidate: ISalvageCandidate = {
    source: 'unit',
    unitId,
    designation: 'Atlas AS7-D',
    destroyedFromBattle: battleId,
    finalStatus: 'crippled',
    damageLevel: DamageLevel.Heavy,
    originalValue: 400,
    recoveredValue: 100,
    recoveryPercentage: 0.25,
    repairCostEstimate: 300,
    disposition: 'mercenary',
    status: 'awarded',
    recovery: prepareSalvageUnitRecovery(
      {
        unitId,
        unitRef: atlas.id,
        unitSource: 'canonical',
        side: GameSide.Opponent,
        destroyed: false,
        finalStatus: UnitFinalStatus.Crippled,
        armorRemaining: { CT: 3 },
        internalsRemaining: { CT: 7 },
        destroyedLocations: [],
        destroyedComponents: [],
        heatEnd: 0,
        ammoRemaining: {},
        pilotState: {
          conscious: true,
          wounds: 0,
          killed: false,
          finalStatus: PilotFinalStatus.Active,
        },
      },
      battleId,
      '2026-11-07T00:00:00Z',
    ),
  };
  return {
    pool: {
      battleId,
      contractId: null,
      candidates: [],
      order: [0],
      totalEstimatedValue: 100,
      hostileTerritory: false,
    },
    mercenaryAward: {
      side: 'mercenary',
      candidates: [candidate],
      totalValue: 100,
      estimatedRepairCost: 300,
    },
    employerAward: {
      side: 'employer',
      candidates: [],
      totalValue: 0,
      estimatedRepairCost: 0,
    },
    splitMethod: 'contract',
    processed: true,
  };
}

async function save(): Promise<void> {
  expect((await persistence().saveCampaign()).status).toBe('saved');
}

/** Drops every copy in the browser and loads what the server stored. */
async function reload(): Promise<void> {
  const { id } = live();
  localStorage.clear();
  resetCampaignStore();
  roster().reset();
  persistence().reset();
  expect(await persistence().loadCampaign(id)).toBe(true);
}

/** The save as it was before acceptance was recorded on the award. */
async function asOlderSave(): Promise<void> {
  change({
    salvageAllocations: Object.fromEntries(
      Object.entries(live().salvageAllocations!).map(([id, allocation]) => [
        id,
        {
          ...allocation,
          mercenaryAward: {
            ...allocation.mercenaryAward,
            candidates: allocation.mercenaryAward.candidates.map((one) => ({
              ...one,
              status: 'awarded' as const,
            })),
          },
        },
      ]),
    ),
  });
  await save();
  await reload();
  expect(new Set(stored())).toEqual(new Set(['awarded']));
}

async function sell(unitId = WRECK) {
  const quote = await quoteUnitSale(unitId);
  if (quote.kind !== 'price') throw new Error(quote.reason);
  return sellUnit(unitId, quote.price);
}

/** Every way a unit leaves the company for good. */
const DEPARTURES: readonly (readonly [
  string,
  () => Promise<{ readonly applied: boolean }>,
])[] = [
  ['is sold', () => sell()],
  [
    'is handed over for a loan',
    async () => {
      change({
        loans: [
          {
            id: 'loan-1',
            principal: 1_000_000,
            interestRate: 0.1,
            termDays: 100,
            dailyRepayment: 11_000,
            remainingBalance: 400_000,
            takenOnDate: '3025-01-01',
            status: 'active',
            overdue: true,
            collateral: 450_000,
          },
        ],
      });
      return defaultOnLoan('loan-1', { unitIds: [WRECK], parts: [] });
    },
  ],
  [
    'is lost again and paid for by the employer',
    async () => {
      const state = live().unitCombatStates[WRECK];
      change({
        unitCombatStates: {
          [WRECK]: { ...state, combatReady: false, leftOnField: true },
        },
        battleLossOffers: [
          {
            matchId: 'later-battle',
            contractId: 'contract-1',
            unitId: WRECK,
            unitName: 'Atlas AS7-D',
            amount: 500,
          },
        ],
      });
      return chooseBattleLoss(WRECK, 'money');
    },
  ],
];

beforeAll(async () => {
  global.fetch = (async (url: string) => ({
    ok: true,
    status: 200,
    json: async () =>
      JSON.parse(
        fs.readFileSync(path.join(process.cwd(), 'public', url), 'utf8'),
      ) as unknown,
  })) as unknown as typeof fetch;
  await getEquipmentLoader().loadOfficialEquipment();
  global.fetch = originalFetch;
});

beforeEach(async () => {
  localStorage.clear();
  resetCampaignStore();
  roster().reset();
  persistence().reset();
  global.fetch = send as typeof fetch;
  jest.mocked(fetchAssignedDesign).mockResolvedValue({
    kind: 'bound',
    unitSource: 'canonical',
    design: atlas as never,
    digest: 'a'.repeat(64),
  });
  jest.spyOn(getCanonicalUnitService(), 'getIndex').mockResolvedValue([
    mapRawIndexEntry({
      id: atlas.id,
      chassis: atlas.chassis,
      model: atlas.model,
      tonnage: atlas.tonnage,
      techBase: 'INNER_SPHERE',
      path: 'fixture.json',
    }),
  ]);
  const id = campaignStore().getState().createCampaign('Wrecks', 'mercenary');
  roster().initRoster(id);
  change({
    finances: { transactions: [], balance: new Money(1_000) },
    salvageAllocations: { 'battle-1': award('battle-1') },
  } as Partial<ICampaign>);
  await save();
});

afterEach(() => {
  jest.restoreAllMocks();
  persistence().reset();
  resetCampaignStore();
  roster().reset();
  global.fetch = originalFetch;
});

/** Nothing brings the wreck back, on this page or after a reload. */
async function expectGoneForGood(): Promise<void> {
  const before = ledger();
  for (const again of [false, true]) {
    if (again) await reload();
    expect(bay()).toEqual(['accepted']);
    expect(await accept()).toEqual(TAKEN);
    expect(await setSalvageItemStatus(WRECK, 'declined')).toEqual(TAKEN);
    expect(owned()).toEqual({ roster: [], forces: [] });
    expect(ledger()).toEqual(before);
  }
}

describe.each(DEPARTURES)('a salvaged wreck that %s', (_way, leave) => {
  it('cannot be taken again', async () => {
    expect(await accept()).toEqual({ applied: true });
    expect(await leave()).toMatchObject({ applied: true });
    await expectGoneForGood();
  });

  it('cannot be taken again from an older save that still had it', async () => {
    expect(await accept()).toEqual({ applied: true });
    await asOlderSave();
    expect(bay()).toEqual(['accepted']);
    expect(await leave()).toMatchObject({ applied: true });
    await expectGoneForGood();
  });
});

it.each([DEPARTURES[0], DEPARTURES[2]])(
  'an older save whose ledger shows that the wreck %s does not offer it again',
  async (_way, leave) => {
    expect(await accept()).toEqual({ applied: true });
    expect(await leave()).toMatchObject({ applied: true });
    await asOlderSave();
    await expectGoneForGood();
  },
);

it('sells the wreck once in the stored ledger, however often it is tried', async () => {
  for (let n = 0; n < 2; n++) {
    await accept();
    if (roster().units.length > 0) await sell();
  }
  await save();
  const read = readCampaign(live().id);
  if (read.kind !== 'ok') throw new Error(read.kind);
  expect(read.record.body.finances.transactions.map(({ id }) => id)).toEqual([
    unitSaleId(WRECK),
  ]);
});

it('still takes the wreck of another battle, and sells it under its own ID', async () => {
  const second = 'opponent-2-atlas-as7-d';
  expect(await accept()).toEqual({ applied: true });
  expect(await sell()).toMatchObject({ applied: true });
  change({
    salvageAllocations: {
      ...live().salvageAllocations,
      'battle-2': award('battle-2', second),
    },
  });
  expect(bay()).toEqual(['accepted', 'pending']);
  expect(await accept(second)).toEqual({ applied: true });
  expect(owned()).toEqual({ roster: [second], forces: [second] });
  expect(await accept()).toEqual(TAKEN);
  expect(await sell(second)).toMatchObject({ applied: true });
  expect(ledger()).toEqual([unitSaleId(WRECK), unitSaleId(second)]);
});

it.each([
  ['this save', 'accepted', 'accepted'],
  // Nothing in it says which of the two was sold, so neither is guessed.
  ['an older save', 'awarded', 'pending'],
])(
  'does not say in %s that a wreck of the same ID from another battle was taken',
  async (save, status, shown) => {
    expect(await accept()).toEqual({ applied: true });
    if (save === 'an older save') await asOlderSave();
    change({
      salvageAllocations: {
        ...live().salvageAllocations,
        'battle-2': award('battle-2'),
      },
    });
    expect(await sell()).toMatchObject({ applied: true });
    expect(stored()).toEqual([status, 'awarded']);
    expect(bay()).toEqual([shown, 'pending']);
    expect(await accept()).toEqual({
      applied: false,
      reason: 'The salvage identity is missing or ambiguous.',
    });
  },
);

it('leaves the award as it was when the sale is refused', async () => {
  expect(await accept()).toEqual({ applied: true });
  await asOlderSave();
  const quote = await quoteUnitSale(WRECK);
  if (quote.kind !== 'price') throw new Error(quote.reason);
  await save();
  global.fetch = (async (url: string, init?: RequestInit) =>
    init?.method === 'PUT'
      ? { ok: false, status: 400, json: async () => ({}) }
      : send(url, init)) as unknown as typeof fetch;
  expect(await sellUnit(WRECK, quote.price)).toMatchObject({ applied: false });
  expect(stored()).toEqual(['awarded']);
  expect(owned()).toEqual({ roster: [WRECK], forces: [WRECK] });
  // It is still here, so taking it again changes nothing.
  expect(await accept()).toEqual({ applied: true });
  expect(roster().units).toHaveLength(1);
});

it('puts no part in stores for a whole wreck', async () => {
  expect(await accept()).toEqual({ applied: true });
  expect(live().partsInventory ?? []).toEqual([]);
});
