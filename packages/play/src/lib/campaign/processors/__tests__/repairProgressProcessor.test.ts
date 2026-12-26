import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type {
  IUnitCombatState,
  IUnitMaxState,
} from '@/types/campaign/UnitCombatState';

import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CampaignType } from '@/types/campaign/CampaignType';
import { Money } from '@/types/campaign/Money';
import { createInitialCombatState } from '@/types/campaign/UnitCombatState';

import { repairProgressProcessor } from '../repairProgressProcessor';

interface ITestPartsInventoryItem {
  readonly inventoryId: string;
  readonly partId: string;
  readonly partName: string;
  readonly quantity: number;
  readonly source: 'salvage' | 'acquisition' | 'manual' | 'repair-return';
  readonly acquiredAt: string;
}

type ICampaignWithRepairProgress = ICampaign & {
  readonly partsInventory?: readonly ITestPartsInventoryItem[];
  readonly repairQueue?: readonly IRepairTicket[];
  readonly unitMaxStates?: Readonly<Record<string, IUnitMaxState>>;
};

const TEST_DATE = new Date('3025-03-01T00:00:00.000Z');

function makeCombatState(): IUnitCombatState {
  return {
    ...createInitialCombatState({
      unitId: 'unit-alpha',
      armorPerLocation: { CT: 10 },
      structurePerLocation: { CT: 6 },
      ammoPerBin: {},
    }),
    currentArmorPerLocation: { CT: 4 },
  };
}

function makeTicket(overrides: Partial<IRepairTicket> = {}): IRepairTicket {
  return {
    ticketId: 'repair-ct-armor',
    unitId: 'unit-alpha',
    kind: 'armor',
    location: 'CT',
    pointsToRestore: 6,
    expectedHours: 4,
    partsRequired: [],
    source: 'combat',
    matchId: 'match-1',
    createdAt: '3025-02-28T00:00:00.000Z',
    status: 'queued',
    ...overrides,
  };
}

function makeCampaign(
  overrides: Partial<ICampaignWithRepairProgress> = {},
): ICampaignWithRepairProgress {
  return {
    id: 'camp-1',
    name: 'Repair Test',
    currentDate: TEST_DATE,
    factionId: 'mercenary',
    forces: new Map(),
    rootForceId: 'force-root',
    missions: new Map(),
    finances: { transactions: [], balance: new Money(0) },
    factionStandings: {},
    options: createDefaultCampaignOptions(),
    campaignType: CampaignType.MERCENARY,
    createdAt: TEST_DATE.toISOString(),
    updatedAt: TEST_DATE.toISOString(),
    unitCombatStates: { 'unit-alpha': makeCombatState() },
    unitMaxStates: {
      'unit-alpha': {
        unitId: 'unit-alpha',
        maxArmorPerLocation: { CT: 10 },
        maxStructurePerLocation: { CT: 6 },
        maxAmmoPerBin: {},
      },
    },
    ...overrides,
  };
}

describe('repairProgressProcessor', () => {
  it('prunes a terminal-only queue without consuming parts or changing carried damage', () => {
    const campaign = makeCampaign({
      repairQueue: [
        makeTicket({ status: 'completed' }),
        makeTicket({ ticketId: 'cancelled', status: 'cancelled' }),
      ],
    });
    const result = repairProgressProcessor.process(campaign, TEST_DATE);
    expect(result.campaign.repairQueue).toEqual([]);
    expect(result.campaign.unitCombatStates).toEqual(campaign.unitCombatStates);
    expect(result.events).toEqual([]);
  });

  it('resumes parts-needed work when inventory arrives, then does not consume it twice', () => {
    const item = {
      inventoryId: 'lot',
      partId: 'armor',
      partName: 'Armor',
      quantity: 3,
      source: 'manual' as const,
      acquiredAt: TEST_DATE.toISOString(),
    };
    const campaign = makeCampaign({
      repairQueue: [
        makeTicket({
          status: 'parts-needed',
          partsRequired: [{ partId: 'armor', quantity: 2, matched: false }],
        }),
      ],
      partsInventory: [item],
    });
    const first = repairProgressProcessor.process(campaign, TEST_DATE);
    expect(first.campaign.partsInventory?.[0].quantity).toBe(1);
    expect(
      first.campaign.unitCombatStates['unit-alpha'].currentArmorPerLocation.CT,
    ).toBe(10);
    const second = repairProgressProcessor.process(first.campaign, TEST_DATE);
    expect(second.campaign.partsInventory).toEqual(
      first.campaign.partsInventory,
    );
    expect(second.campaign.unitCombatStates).toEqual(
      first.campaign.unitCombatStates,
    );
    expect(second.campaign.repairQueue).toEqual([]);
  });

  it('completes an affordable queued armor ticket and restores carried damage', () => {
    const campaign = makeCampaign({ repairQueue: [makeTicket()] });

    const result = repairProgressProcessor.process(campaign, TEST_DATE);
    const updated = result.campaign as ICampaignWithRepairProgress;

    expect(updated.repairQueue?.[0].status).toBe('completed');
    expect(updated.repairQueue?.[0].remainingHours).toBe(0);
    expect(
      updated.unitCombatStates['unit-alpha'].currentArmorPerLocation.CT,
    ).toBe(10);
    expect(result.events.map((event) => event.type)).toContain(
      'repair_completed',
    );
  });

  it('blocks tickets with missing required parts and leaves damage unchanged', () => {
    const ticket = makeTicket({
      partsRequired: [
        { partId: 'standard-armor-plate', quantity: 2, matched: false },
      ],
    });
    const campaign = makeCampaign({
      repairQueue: [ticket],
      partsInventory: [],
    });

    const result = repairProgressProcessor.process(campaign, TEST_DATE);
    const updated = result.campaign as ICampaignWithRepairProgress;

    expect(updated.repairQueue?.[0].status).toBe('parts-needed');
    expect(
      updated.unitCombatStates['unit-alpha'].currentArmorPerLocation.CT,
    ).toBe(4);
    expect(result.events.map((event) => event.type)).toContain(
      'repair_blocked',
    );
  });

  it('consumes matched warehouse parts when repair completes', () => {
    const ticket = makeTicket({
      partsRequired: [
        { partId: 'standard-armor-plate', quantity: 2, matched: false },
      ],
    });
    const campaign = makeCampaign({
      repairQueue: [ticket],
      partsInventory: [
        {
          inventoryId: 'part-bin-1',
          partId: 'standard-armor-plate',
          partName: 'Standard armor plate',
          quantity: 2,
          source: 'salvage',
          acquiredAt: '3025-02-25T00:00:00.000Z',
        },
      ],
    });

    const result = repairProgressProcessor.process(campaign, TEST_DATE);
    const updated = result.campaign as ICampaignWithRepairProgress;

    expect(updated.repairQueue?.[0].status).toBe('completed');
    expect(updated.partsInventory).toEqual([]);
  });

  it('does not give a part to two repairs on one day', () => {
    const partsRequired = [
      { partId: 'medium-laser', quantity: 1, matched: false },
    ];
    const campaign = makeCampaign({
      partsInventory: [
        {
          inventoryId: 'lot-1',
          partId: 'medium-laser',
          partName: 'Medium Laser',
          quantity: 1,
          source: 'salvage',
          acquiredAt: TEST_DATE.toISOString(),
        },
      ],
      repairQueue: [
        makeTicket({ ticketId: 'first', expectedHours: 1, partsRequired }),
        makeTicket({
          ticketId: 'second',
          location: 'HD',
          expectedHours: 1,
          partsRequired,
        }),
      ],
    });

    const { campaign: after } = repairProgressProcessor.process(
      campaign,
      TEST_DATE,
    );

    expect(after.repairQueue?.map(({ status }) => status)).toEqual([
      'completed',
      'parts-needed',
    ]);
    expect(after.partsInventory).toEqual([]);
  });

  it('funds the lower priority ordinal first and keeps the stored queue order', () => {
    // Both tickets have their parts, so only priority decides who is funded:
    // 6 + 6 hours exceed the 8-hour day. The later-created ticket carries the
    // lower ordinal, so neither stored order nor createdAt would pick it.
    const plate = {
      partId: 'standard-armor-plate',
      quantity: 1,
      matched: false,
    };
    const earlier = makeTicket({
      ticketId: 'earlier-priority-1',
      pointsToRestore: 3,
      expectedHours: 6,
      partsRequired: [plate],
      createdAt: '3025-02-27T00:00:00.000Z',
      priority: 1,
    });
    const later = makeTicket({
      ticketId: 'later-priority-0',
      location: 'HD',
      pointsToRestore: 3,
      expectedHours: 6,
      partsRequired: [plate],
      createdAt: '3025-02-28T00:00:00.000Z',
      priority: 0,
    });
    const campaign = makeCampaign({
      repairQueue: [earlier, later],
      partsInventory: [
        {
          inventoryId: 'part-bin-1',
          partId: 'standard-armor-plate',
          partName: 'Standard armor plate',
          quantity: 2,
          source: 'salvage',
          acquiredAt: '3025-02-25T00:00:00.000Z',
        },
      ],
    });

    const result = repairProgressProcessor.process(campaign, TEST_DATE);
    const queue = (result.campaign as ICampaignWithRepairProgress).repairQueue;

    expect(queue?.map((ticket) => ticket.ticketId)).toEqual([
      'earlier-priority-1',
      'later-priority-0',
    ]);
    expect(queue?.[1].status).toBe('completed');
    expect(queue?.[0].status).toBe('in-progress');
    expect(queue?.[0].remainingHours).toBe(4);
  });
});
