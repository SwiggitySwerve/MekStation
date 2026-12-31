/**
 * What the player asks for in a co-op campaign. While a day is being saved the
 * choice has to wait, because that save can take back everything done since the
 * day began. Otherwise it is answered once its own save is.
 */
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type { ISalvageAllocation } from '@/types/campaign/Salvage';

import { DayPhase } from '@/lib/campaign/dayPipeline';
import { prepareSalvageUnitRecovery } from '@/lib/campaign/salvage/salvageUnitRecovery';
import { loadStarMap } from '@/lib/starmap/starMap';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { mapRawIndexEntry } from '@/services/units/unitIndexMapper';
import { DamageLevel } from '@/types/campaign/Salvage';
import {
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import {
  reorderRepairTicketPriority,
  setSalvageItemStatus,
} from '../campaignBayActions';
import { takeLoan } from '../loanActions';
import { useCampaignPersistenceStore } from '../useCampaignPersistenceStore';
import { useCampaignRosterStore } from '../useCampaignRosterStore';
import { useCampaignStore as campaignStore } from '../useCampaignStore';
import {
  battleRosterEntry,
  buildDayWorld,
  resetDayWorld,
} from './campaignDayWorld.test-helpers';
import { jsonResponse } from './stubCampaignStore.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

function makeRepairTicket(
  overrides: Partial<IRepairTicket> = {},
): IRepairTicket {
  return {
    ticketId: 'ticket-1',
    unitId: 'unit-atlas',
    kind: 'armor',
    location: 'CT',
    expectedHours: 6,
    partsRequired: [],
    source: 'combat',
    matchId: 'match-1',
    createdAt: '3025-01-01T00:00:00.000Z',
    status: 'queued',
    ...overrides,
  };
}

/** A contract-split salvage allocation whose only candidate goes to the unit. */
function allocationOf(
  candidate: ISalvageAllocation['pool']['candidates'][number],
): ISalvageAllocation {
  const totalValue = candidate.recoveredValue;
  return {
    pool: {
      battleId: candidate.destroyedFromBattle,
      contractId: 'contract-1',
      candidates: [candidate],
      totalEstimatedValue: totalValue,
      hostileTerritory: false,
    },
    employerAward: {
      side: 'employer',
      candidates: [],
      totalValue: 0,
      estimatedRepairCost: 0,
    },
    mercenaryAward: {
      side: 'mercenary',
      candidates: [candidate],
      totalValue,
      estimatedRepairCost: candidate.repairCostEstimate,
    },
    splitMethod: 'contract',
    processed: false,
  };
}

function makeAllocation(): ISalvageAllocation {
  const candidate = {
    source: 'unit' as const,
    recovery: prepareSalvageUnitRecovery(
      {
        unitId: 'enemy-atlas',
        unitRef: 'atlas-as7-d',
        unitSource: 'canonical',
        side: GameSide.Opponent,
        destroyed: true,
        finalStatus: UnitFinalStatus.Destroyed,
        armorRemaining: { CT: 0 },
        internalsRemaining: { CT: 0 },
        destroyedLocations: ['CT'],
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
      'match-1',
      '2026-11-07T00:00:00Z',
    ),
    unitId: 'enemy-atlas',
    designation: 'Atlas AS7-D',
    destroyedFromBattle: 'match-1',
    finalStatus: 'destroyed' as const,
    damageLevel: DamageLevel.Heavy,
    originalValue: 8_000_000,
    recoveredValue: 2_000_000,
    recoveryPercentage: 0.25,
    repairCostEstimate: 500_000,
    partId: 'salvage-atlas',
    disposition: 'mercenary' as const,
    status: 'pending' as const,
  };
  return allocationOf(candidate);
}

function makePartAllocation(): ISalvageAllocation {
  const candidate = {
    source: 'part' as const,
    unitId: 'enemy-hunchback',
    designation: 'AC/20',
    destroyedFromBattle: 'match-2',
    finalStatus: 'destroyed' as const,
    damageLevel: DamageLevel.Moderate,
    originalValue: 300_000,
    recoveredValue: 150_000,
    recoveryPercentage: 0.5,
    repairCostEstimate: 0,
    partId: 'ac20',
    location: 'RT',
    disposition: 'mercenary' as const,
    status: 'pending' as const,
  };
  return allocationOf(candidate);
}

const live = (): ICampaignWithCommand => campaignStore().getState().campaign!;

/** Everything these choices change. */
const state = () => ({
  loans: live().loans?.length ?? 0,
  balance: live().finances.balance.amount,
  priorities: live().repairQueue?.map(({ priority }) => priority),
  salvage: Object.values(live().salvageAllocations ?? {}).flatMap(
    ({ mercenaryAward }) =>
      mercenaryAward.candidates.map(({ status }) => status),
  ),
  stores: live().partsInventory?.length ?? 0,
  rosterUnits: useCampaignRosterStore.getState().units.length,
  forceUnits: live().forces.get(live().rootForceId)?.unitIds.length,
});

/** A saved host campaign with work in both bays, whose next save waits. */
async function hostWorld() {
  const world = await buildDayWorld('coop', {
    matchId: 'match-choices',
    date: new Date('3025-06-10T00:00:00Z'),
    processor: {
      id: 'nothing',
      phase: DayPhase.UNITS,
      displayName: 'Nothing',
      process: (campaign) => ({ campaign, events: [] }),
    },
    rosterEntry: battleRosterEntry,
  });
  jest.spyOn(getCanonicalUnitService(), 'getIndex').mockResolvedValue([
    mapRawIndexEntry({
      id: 'atlas-as7-d',
      chassis: 'Atlas',
      model: 'AS7-D',
      tonnage: 100,
      techBase: 'INNER_SPHERE',
      path: 'fixture.json',
    }),
  ]);
  world.store.setState({
    campaign: {
      ...live(),
      options: { ...live().options, useLoanSystem: true, loanLimits: false },
      repairQueue: ['ticket-1', 'ticket-2'].map((ticketId) =>
        makeRepairTicket({ ticketId }),
      ),
      salvageAllocations: {
        'match-1': makeAllocation(),
        'match-2': makePartAllocation(),
      },
    },
  });
  useCampaignPersistenceStore.getState().markDirty();
  await useCampaignPersistenceStore.getState().saveCampaign();
  world.server.holdPuts = true;
  return world;
}

async function dayBeingSaved(world: Awaited<ReturnType<typeof hostWorld>>) {
  const day = world.store.getState().advanceDay();
  while (world.server.heldPuts.length === 0)
    await new Promise((resolve) => setTimeout(resolve, 0));
  return {
    end: async (mode: 'ok' | 'fail') => {
      world.server.holdPuts = false;
      world.server.heldPuts[0](mode);
      return day;
    },
  };
}

const CHOICES = [
  {
    choice: 'taking a loan',
    choose: () =>
      takeLoan({ principal: 100_000, interestRate: 0.1, termDays: 365 }),
    changes: { loans: 1, balance: 100_000 },
  },
  {
    choice: 'the order of repairs',
    choose: () => reorderRepairTicketPriority(['ticket-2', 'ticket-1']),
    changes: { priorities: [1, 0] },
  },
  {
    choice: 'accepting a salvaged part',
    choose: () => setSalvageItemStatus('ac20', 'accepted'),
    changes: { salvage: ['pending', 'accepted'], stores: 1 },
  },
  {
    choice: 'declining salvage',
    choose: () => setSalvageItemStatus('ac20', 'declined'),
    changes: { salvage: ['pending', 'declined'] },
  },
  {
    choice: 'accepting a salvaged unit',
    choose: () => setSalvageItemStatus('salvage-atlas', 'accepted'),
    changes: {
      salvage: ['awarded', 'pending'],
      rosterUnits: 1,
      forceUnits: 1,
    },
  },
];

beforeAll(loadStarMap);
beforeEach(resetDayWorld);
afterEach(resetDayWorld);

it.each(CHOICES)(
  'does not promise $choice when the day is then lost, and takes it afterwards',
  async ({ choose, changes }) => {
    const world = await hostWorld();
    const before = state();
    const day = await dayBeingSaved(world);
    const answer = Promise.resolve(choose());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(await day.end('fail')).toBeNull();
    // Whoever was told yes would have to find it done.
    const { applied, reason } = (await answer) as {
      applied: boolean;
      reason?: string;
    };
    expect({ applied, state: state() }).toEqual({
      applied: false,
      state: before,
    });
    expect(reason).toBe('Wait for the campaign clock to finish advancing.');

    expect(await choose()).toEqual({ applied: true });
    expect(state()).toEqual({ ...before, ...changes });
  },
);

it.each(CHOICES)(
  'leaves the saved day alone and takes $choice after it',
  async ({ choose, changes }) => {
    const world = await hostWorld();
    const before = state();
    const day = await dayBeingSaved(world);
    const computed = live();
    expect(await choose()).toMatchObject({ applied: false });
    expect(live()).toBe(computed);
    expect(await day.end('ok')).not.toBeNull();
    expect(state()).toEqual(before);

    expect(await choose()).toEqual({ applied: true });
    expect(state()).toEqual({ ...before, ...changes });
  },
);

/** What the activity log holds of this. The log is shared by all campaigns. */
const logged = () =>
  campaignStore()
    .getState()
    .activityLog.map(({ campaignId, message }) => ({ campaignId, message }));

const REFUSED = {
  applied: false,
  reason: 'MekStation answered with error 500',
};

/** A salvaged unit joins the roster too, so it is saved as a trade. */
const SAVED_ALONE = CHOICES.filter(
  ({ changes }) => !('rosterUnits' in changes),
);

describe.each(SAVED_ALONE)(
  '$choice, by its own save',
  ({ choose, changes }) => {
    const isLoan = 'loans' in changes;
    const entries = (campaignId: string) =>
      isLoan
        ? [{ campaignId, message: 'Loan disbursement: 100,000 C-bills' }]
        : [];

    /** The choice made, with its save on the way to the server. */
    async function chosen(world: Awaited<ReturnType<typeof hostWorld>>) {
      const answer = Promise.resolve(choose());
      while (world.server.heldPuts.length === 0)
        await new Promise((resolve) => setTimeout(resolve, 0));
      return async (mode: 'ok' | 'fail') => {
        world.server.holdPuts = false;
        world.server.heldPuts[0](mode);
        return answer;
      };
    }

    it('says no when the save is refused, and yes when it is tried again', async () => {
      const world = await hostWorld();
      const before = state();
      const { id } = live();
      const log = logged();
      expect(await (await chosen(world))('fail')).toEqual(REFUSED);
      expect(state()).toEqual(before);
      expect(logged()).toEqual(log);

      expect(await choose()).toEqual({ applied: true });
      expect(state()).toEqual({ ...before, ...changes });
      expect(logged()).toEqual([...entries(id), ...log]);
    });

    it('happens once when the answer is lost and it is tried again', async () => {
      const world = await hostWorld();
      world.server.holdPuts = false;
      const before = state();
      const answer = global.fetch;
      let lost = false;
      global.fetch = jest.fn(async (url: unknown, init?: RequestInit) => {
        const response = await answer(url as string, init);
        if (lost || init?.method !== 'PUT') return response;
        lost = true;
        throw new TypeError('Failed to fetch');
      }) as unknown as typeof fetch;
      expect(await choose()).toEqual({
        applied: false,
        reason: 'MekStation did not answer',
      });
      expect(state()).toEqual(before);
      // The server knows the same change again, but not a part stored a moment
      // later: it opens the copy that has the first one.
      expect(await choose()).toEqual(
        'stores' in changes
          ? {
              applied: false,
              reason: expect.stringContaining('Check it before'),
            }
          : { applied: true },
      );
      expect(state()).toEqual({ ...before, ...changes });
      expect(world.server.record?.body.loans ?? []).toHaveLength(
        isLoan ? 1 : 0,
      );
    });

    it.each(['ok', 'fail'] as const)(
      'belongs to its campaign when another one is open at the answer (%s)',
      async (mode) => {
        const world = await hostWorld();
        const { id } = live();
        const end = await chosen(world);
        world.store.getState().switchCampaign({ ...live(), id: 'another' });
        const other = live();
        expect(await end(mode)).toEqual(
          mode === 'ok' ? { applied: true } : REFUSED,
        );
        expect(live()).toBe(other);
        expect(logged()).toEqual(mode === 'ok' ? entries(id) : []);
      },
    );

    it('is lost with the day that was started on it', async () => {
      const world = await hostWorld();
      const before = state();
      const { currentDate } = live();
      const end = await chosen(world);
      const day = world.store.getState().advanceDay();
      expect((await end('fail')).applied).toBe(false);
      expect(await day).toBeNull();
      expect(state()).toEqual(before);
      expect(live().currentDate).toEqual(currentDate);
    });

    it('is not for a guest', async () => {
      const world = await hostWorld();
      world.store.setState({
        campaign: {
          ...live(),
          coopSession: { ...live().coopSession!, mode: 'guest' },
        },
      });
      const before = live();
      expect(await choose()).toMatchObject({ applied: false });
      expect(live()).toBe(before);
      expect(world.server.heldPuts).toEqual([]);
    });
  },
);

it('has the player check a loan while the host has to sign in again', async () => {
  const world = await hostWorld();
  world.server.holdPuts = false;
  const before = state();
  const answer = global.fetch;
  global.fetch = jest.fn(async (url: unknown, init?: RequestInit) =>
    init?.method === 'PUT'
      ? jsonResponse(401, {
          error: 'refused',
          kind: 'refused',
          code: 'HOST_SESSION_EXPIRED',
          reason: 'expired',
          matchId: 'match-choices',
        })
      : answer(url as string, init),
  ) as unknown as typeof fetch;
  const no = {
    applied: false,
    reason: 'refused. Check the save status before you try again.',
  };
  expect(await CHOICES[0].choose()).toEqual(no);
  expect(state()).toEqual(before);
  expect(logged()).toEqual([]);

  // A second edit meanwhile keeps the loan, unsaved. Another one would be a
  // second loan.
  const loan = CHOICES[0].choose();
  expect(await CHOICES[1].choose()).toEqual(no);
  expect(await loan).toEqual(no);
  expect(state().loans).toBe(1);
  expect(useCampaignPersistenceStore.getState().dirty).toBe(true);
});
