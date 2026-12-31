/**
 * What the player asks for while a co-op day is being saved. Such a save can
 * take back everything done since the day began, so the choice has to wait.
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
