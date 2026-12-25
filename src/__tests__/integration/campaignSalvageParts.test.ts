/**
 * Salvaged parts wait for the player's decision, and an accepted part reaches
 * stores where the waiting repair ticket finds it.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type { ISalvageAllocation } from '@/types/campaign/Salvage';
import type {
  ICombatOutcome,
  IUnitCombatDelta,
} from '@/types/combat/CombatOutcome';

import { selectSalvageBay } from '@/lib/campaign/bays/campaignBaySelectors';
import { hasRequiredParts } from '@/lib/campaign/partsInventory';
import { repairProgressProcessor } from '@/lib/campaign/processors/repairProgressProcessor';
import { buildTicketsFromUnitState } from '@/lib/campaign/repair/repairQueueBuilder';
import { computeSalvage } from '@/lib/campaign/salvage/salvageEngine';
import { setSalvageItemStatus } from '@/stores/campaign/campaignBayActions';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createContract } from '@/types/campaign/Mission';
import {
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

const UNIT = 'roster-1';
const NOW = '3025-06-01T00:00:00.000Z';

/** The names a battle records are the critical-slot texts of the unit file. */
function componentTicket(name: string): IRepairTicket {
  const [ticket] = buildTicketsFromUnitState({
    state: {
      unitId: UNIT,
      currentArmorPerLocation: { CT: 10 },
      currentStructurePerLocation: { CT: 6 },
      destroyedLocations: [],
      destroyedComponents: [
        {
          location: 'unknown',
          slot: -1,
          componentType: 'unknown',
          name,
          destroyedAt: 'match-1',
        },
      ],
      heatEnd: 0,
      ammoRemaining: {},
      combatReady: true,
      lastCombatOutcomeId: 'match-1',
      lastUpdated: NOW,
    },
    maxState: {
      unitId: UNIT,
      maxArmorPerLocation: { CT: 10 },
      maxStructurePerLocation: { CT: 6 },
      maxAmmoPerBin: {},
    },
    matchId: 'match-1',
    createdAt: NOW,
  });
  return ticket;
}

function seed(updates: Partial<ICampaign> = {}): ICampaign {
  const store = campaignStore();
  store.getState().createCampaign('Parts', 'mercenary');
  const base = store.getState().campaign!;
  store.getState().updateCampaign({
    options: { ...base.options, useAcquisitionSystem: true },
    ...updates,
  });
  return store.getState().campaign!;
}

const live = (): ICampaign => campaignStore().getState().campaign!;

/** Run the repair step of one day after another. */
function runDays(campaign: ICampaign, days: number): ICampaign {
  let next = campaign;
  for (let day = 1; day <= days; day += 1) {
    const date = new Date(
      campaign.currentDate.getTime() + day * 24 * 60 * 60 * 1000,
    );
    next = repairProgressProcessor.process(next, date).campaign;
  }
  return next;
}

function wreck(
  unitId: string,
  destroyedComponents: readonly string[],
): IUnitCombatDelta {
  return {
    unitId,
    side: GameSide.Opponent,
    destroyed: true,
    finalStatus: UnitFinalStatus.Destroyed,
    armorRemaining: { CT: 0 },
    internalsRemaining: { CT: 0 },
    destroyedLocations: ['CT'],
    destroyedComponents,
    heatEnd: 0,
    ammoRemaining: {},
    pilotState: {
      conscious: true,
      wounds: 0,
      killed: false,
      finalStatus: PilotFinalStatus.Active,
    },
  };
}

/** A battle's salvage on a contract that gives the player all of it. */
function salvageFrom(
  matchId: string,
  destroyedComponents: readonly string[],
): ISalvageAllocation {
  const outcome = {
    matchId,
    contractId: 'contract-1',
    capturedAt: NOW,
    report: { winner: GameSide.Player, log: [] },
    unitDeltas: [wreck('opponent-1-enemy', destroyedComponents)],
  } as unknown as ICombatOutcome;
  const contract = createContract({
    id: 'contract-1',
    name: 'Raid',
    employerId: 'davion',
    targetId: 'liao',
  });
  return computeSalvage(outcome, {
    ...contract,
    salvageRights: 'Integrated',
    salvagePercent: 100,
  } as typeof contract);
}

beforeEach(() => {
  window.localStorage.clear();
  resetCampaignStore();
  useCampaignPersistenceStore.getState().reset();
});

afterEach(() => {
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
});

describe('salvaged parts', () => {
  it('wait for the player, then reach stores and finish a repair once', () => {
    seed({
      repairQueue: [componentTicket('ISERMediumLaser')],
      salvageAllocations: {
        'match-1': salvageFrom('match-1', ['ISERMediumLaser']),
      },
    });
    const part = selectSalvageBay(live()).find(
      (item) => item.designation === 'ISERMediumLaser',
    )!;
    expect(part.status).toBe('pending');
    expect(live().partsInventory ?? []).toEqual([]);

    expect(setSalvageItemStatus(part.partId, 'accepted')).toEqual({
      applied: true,
    });
    expect(
      selectSalvageBay(live()).find((item) => item.partId === part.partId)
        ?.status,
    ).toBe('accepted');
    expect(live().partsInventory).toHaveLength(1);

    const after = runDays(live(), 1);
    expect(after.repairQueue?.[0].status).toBe('completed');
    expect(after.partsInventory).toEqual([]);

    campaignStore().getState().updateCampaign(after);
    expect(setSalvageItemStatus(part.partId, 'accepted')).toMatchObject({
      applied: false,
    });
    expect(setSalvageItemStatus(part.partId, 'declined')).toMatchObject({
      applied: false,
    });
    expect(live().partsInventory).toEqual([]);
  });

  it('can each be accepted when battles or slots repeat a unit and part', () => {
    seed({
      salvageAllocations: {
        'match-1': salvageFrom('match-1', ['Medium Laser', 'Medium Laser']),
        'match-2': salvageFrom('match-2', ['Medium Laser']),
      },
    });
    const parts = selectSalvageBay(live()).filter(
      (item) => item.designation === 'Medium Laser',
    );
    expect(new Set(parts.map((item) => item.partId)).size).toBe(3);
    for (const { partId } of parts)
      expect(setSalvageItemStatus(partId, 'accepted')).toEqual({
        applied: true,
      });
    const stored = live().partsInventory ?? [];
    expect(stored).toHaveLength(3);
    expect(
      hasRequiredParts(stored, [
        { partId: 'Medium Laser', quantity: 3, matched: false },
      ]),
    ).toBe(true);
  });
});
