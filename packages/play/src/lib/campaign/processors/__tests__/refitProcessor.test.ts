/**
 * Tests for the refit day processor.
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IRefitOrder } from '@/types/campaign/Refit';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type { MechBuildConfig } from '@/utils/construction/constructionRules/types';

import { technicianTarget } from '@/lib/campaign/personnel/supportSkills';
import { CampaignType } from '@/types/campaign/CampaignType';
import { createDefaultCampaignOptions } from '@/types/campaign/createDefaultCampaignOptions';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';
import { Money } from '@/types/campaign/Money';
import { PartQuality } from '@/types/campaign/quality/PartQuality';
import { RefitClass } from '@/types/campaign/Refit';
import { createInitialCombatState } from '@/types/campaign/UnitCombatState';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { CockpitType } from '@/types/construction/CockpitType';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';

import { cancelRefitOrder } from '../../refit/refitPipeline';
import { createRefitProcessor } from '../refitProcessor';
import { makeRosterPilot } from './campaignDays.test-helpers';

let pilots: ICampaignRosterEntry[] = [];
const refitProcessor = createRefitProcessor({
  roster: {
    getState: () => ({ units: [], pilots, applyPilotPatches: () => {} }),
  },
});

const TEST_DATE = new Date('3025-02-01T00:00:00.000Z');

const TARGET_CONFIG: MechBuildConfig = {
  tonnage: 50,
  engineRating: 250,
  engineType: EngineType.STANDARD,
  gyroType: GyroType.STANDARD,
  internalStructureType: InternalStructureType.STANDARD,
  armorType: ArmorTypeEnum.STANDARD,
  totalArmorPoints: 200,
  cockpitType: CockpitType.STANDARD,
  heatSinkType: HeatSinkType.SINGLE,
  totalHeatSinks: 10,
  jumpMP: 0,
};

function makeCampaign(refitOrders: readonly IRefitOrder[]): ICampaign {
  return {
    id: 'camp-1',
    name: 'Test Campaign',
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
    unitCombatStates: {},
    refitOrders,
  };
}

function makeOrder(overrides: Partial<IRefitOrder> = {}): IRefitOrder {
  return {
    id: 'refit-1',
    unitId: 'unit-1',
    targetConfiguration: TARGET_CONFIG,
    targetDesign: {
      unitRef: 'custom-refit',
      sourceVersion: 1,
      chassis: 'Test',
      variant: 'Refit',
      limits: {
        unitId: 'unit-1',
        maxArmorPerLocation: {},
        maxStructurePerLocation: {},
        maxAmmoPerBin: {},
      },
    },
    refitClass: RefitClass.VariantUpgrade,
    estimatedCost: 100_000,
    estimatedHours: 16,
    hoursCompleted: 0,
    status: 'in-progress',
    createdAt: TEST_DATE.toISOString(),
    ...overrides,
  };
}

describe('refitProcessor', () => {
  it.each(['proposed', 'in-progress'] as const)(
    'pauses a legacy duplicate %s order without dropping data',
    (status) => {
      const first = makeOrder({ id: 'first', estimatedHours: 8 });
      const duplicate = makeOrder({
        id: 'duplicate',
        status,
        estimatedHours: 8,
      });
      const other = makeOrder({
        id: 'other',
        unitId: 'unit-2',
        estimatedHours: 8,
      });
      const campaign = makeCampaign([first, duplicate, other]);
      const result = refitProcessor.process(campaign, TEST_DATE);
      expect(result.campaign.refitOrders).toHaveLength(3);
      expect(result.campaign.refitOrders?.slice(0, 2)).toEqual([
        first,
        duplicate,
      ]);
      expect(result.campaign.unitConfigurations?.['unit-1']).toBeUndefined();
      expect(result.campaign.refitOrders?.[2].status).toBe('completed');
      expect(result.events.some((event) => event.severity === 'warning')).toBe(
        true,
      );

      const resolved = {
        ...result.campaign,
        refitOrders: [
          first,
          cancelRefitOrder(duplicate),
          result.campaign.refitOrders![2],
        ],
      };
      const resumed = refitProcessor.process(resolved, TEST_DATE);
      expect(resumed.campaign.refitOrders?.[0].status).toBe('completed');
      expect(resumed.campaign.refitOrders?.[1]).toEqual(
        cancelRefitOrder(duplicate),
      );
    },
  );

  it('never progresses or applies a cancelled target', () => {
    const campaign = makeCampaign([
      makeOrder({ status: 'cancelled', estimatedHours: 8 }),
    ]);
    expect(refitProcessor.process(campaign, TEST_DATE)).toEqual({
      campaign,
      events: [],
    });
  });
  it.each([
    [undefined, true, PartQuality.C],
    [PartQuality.A, true, PartQuality.A],
    [PartQuality.D, undefined, PartQuality.D],
  ] as const)(
    'a finished refit takes quality %s (costs quality: %s) to %s',
    (quality, costsQuality, after) => {
      const kept = quality && { quality, cycleDays: 3 };
      const campaign = {
        ...makeCampaign([makeOrder({ estimatedHours: 16, costsQuality })]),
        ...(kept && { unitMaintenance: { 'unit-1': kept } }),
      };
      const half = refitProcessor.process(campaign, TEST_DATE).campaign;
      expect(half.unitMaintenance).toEqual(campaign.unitMaintenance);
      const { campaign: done, events } = refitProcessor.process(
        half,
        TEST_DATE,
      );
      expect(done.unitMaintenance).toEqual({
        'unit-1': { cycleDays: kept?.cycleDays ?? 0, quality: after },
      });
      expect(events.map(({ type }) => type)).toEqual([
        'refit-completed',
        ...(after === PartQuality.C ? ['refit-quality-lost'] : []),
      ]);
    },
  );

  it('advances an in-progress refit by the day tech-hours', () => {
    const campaign = makeCampaign([makeOrder({ estimatedHours: 100 })]);
    const result = refitProcessor.process(campaign, TEST_DATE);

    const order = result.campaign.refitOrders?.[0];
    expect(order?.hoursCompleted).toBeGreaterThan(0);
    expect(order?.status).toBe('in-progress');
    expect(result.events.some((e) => e.type === 'refit-progressed')).toBe(true);
  });

  it('completes the refit when the hour budget is met and swaps the configuration', () => {
    // estimatedHours equal to one day's allowance so it completes in a tick.
    const campaign = makeCampaign([
      makeOrder({ estimatedHours: 8, hoursCompleted: 0 }),
    ]);
    const result = refitProcessor.process(campaign, TEST_DATE);

    const order = result.campaign.refitOrders?.[0];
    expect(order?.status).toBe('completed');
    expect(result.campaign.unitConfigurations?.['unit-1']).toEqual(
      TARGET_CONFIG,
    );
    expect(result.events.some((e) => e.type === 'refit-completed')).toBe(true);
  });

  it('is a no-op when there are no in-progress refits', () => {
    const campaign = makeCampaign([
      makeOrder({ status: 'completed' }),
      makeOrder({ id: 'refit-2', status: 'proposed' }),
    ]);
    const result = refitProcessor.process(campaign, TEST_DATE);
    expect(result.campaign).toBe(campaign);
    expect(result.events).toEqual([]);
  });

  it('leaves non-in-progress orders untouched while advancing the active one', () => {
    const campaign = makeCampaign([
      makeOrder({ id: 'a', status: 'in-progress', estimatedHours: 100 }),
      makeOrder({ id: 'b', status: 'proposed' }),
    ]);
    const result = refitProcessor.process(campaign, TEST_DATE);
    const b = result.campaign.refitOrders?.find((o) => o.id === 'b');
    expect(b?.status).toBe('proposed');
    expect(b?.hoursCompleted).toBe(0);
  });

  it('cancels the open repair of a part the new design no longer has', () => {
    const order = makeOrder({ estimatedHours: 8 });
    const design = order.targetDesign!;
    const component = (name: string) => ({
      location: 'left_arm',
      slot: 5,
      componentType: 'weapon' as const,
      name,
      destroyedAt: 'match-1',
    });
    const ticket = (name: string, unitId = 'unit-1'): IRepairTicket => ({
      ticketId: `${unitId}-${name}`,
      unitId,
      kind: 'component',
      location: 'left_arm',
      componentName: name,
      expectedHours: 4,
      partsRequired: [],
      source: 'combat',
      matchId: 'match-1',
      createdAt: TEST_DATE.toISOString(),
      status: 'parts-needed',
    });
    const result = refitProcessor.process(
      {
        ...makeCampaign([
          {
            ...order,
            targetDesign: {
              ...design,
              parts: [
                {
                  location: 'left_arm',
                  slotIndex: 6,
                  componentType: 'weapon',
                  componentName: 'Small Laser',
                },
              ],
            },
          },
        ]),
        unitCombatStates: {
          'unit-1': {
            ...createInitialCombatState({
              unitId: 'unit-1',
              armorPerLocation: {},
              structurePerLocation: {},
            }),
            destroyedComponents: [
              component('Medium Laser'),
              component('Small Laser'),
            ],
          },
        },
        repairQueue: [
          ticket('Medium Laser'),
          ticket('Small Laser'),
          ticket('Medium Laser', 'unit-2'),
        ],
      },
      TEST_DATE,
    );
    expect(
      result.campaign.unitCombatStates['unit-1'].destroyedComponents,
    ).toEqual([component('Small Laser')]);
    expect(result.campaign.repairQueue?.map(({ status }) => status)).toEqual([
      'cancelled',
      'parts-needed',
      'parts-needed',
    ]);
  });
});

it('records the day a refit finished, and nothing while it runs', () => {
  const orders = (hoursCompleted: number) =>
    refitProcessor.process(
      makeCampaign([makeOrder({ hoursCompleted })]),
      TEST_DATE,
    ).campaign.refitOrders;
  expect(orders(8)?.[0]?.completedOn).toBe(TEST_DATE.toISOString());
  expect(orders(0)?.[0]?.completedOn).toBeUndefined();
});

describe('the technician’s roll at the end', () => {
  const finish = (changes: Partial<IRefitOrder>) =>
    refitProcessor.process(
      makeCampaign([
        makeOrder({ estimatedHours: 12, hoursCompleted: 8, ...changes }),
      ]),
      TEST_DATE,
    );

  it('starts the work over once when it fails, with the rest of the day', () => {
    // No two dice reach 7 + 6.
    const { campaign, events } = finish({ difficulty: 6 });
    expect(campaign.refitOrders?.[0]).toMatchObject({
      status: 'in-progress',
      failedCheck: true,
      hoursCompleted: 4,
    });
    expect(campaign.unitConfigurations?.['unit-1']).toBeUndefined();
    expect(events).toContainEqual(
      expect.objectContaining({
        type: 'refit-check-failed',
        severity: 'warning',
      }),
    );
  });

  it('finishes the second time without a roll, and an older order the first', () => {
    for (const order of [{ difficulty: 6, failedCheck: true as const }, {}])
      expect(finish(order).campaign.refitOrders?.[0]?.status).toBe('completed');
  });

  it('finishes when the roll reaches the number', () => {
    // Any roll but two passes at 7 - 4.
    const { campaign } = finish({ difficulty: -4 });
    expect(campaign.refitOrders?.[0]?.status).toBe('completed');
  });
});

it('rolls with the skill of each refit’s own technician', () => {
  const tech = (id: string, experienceLevel: MarketExperienceLevel) =>
    makeRosterPilot(id, {
      primaryRole: CampaignPersonnelRole.MEK_TECH,
      experienceLevel,
    });
  const elite = tech('elite', MarketExperienceLevel.ELITE);
  const green = tech('green', MarketExperienceLevel.GREEN);
  pilots = [elite, green];
  // No two dice reach either number, so both failures name it.
  const order = (id: string) =>
    makeOrder({
      id,
      unitId: `unit-${id}`,
      estimatedHours: 8,
      difficulty: 20,
      technicianId: id,
    });
  const { events } = refitProcessor.process(
    makeCampaign([order('green'), order('elite')]),
    TEST_DATE,
  );
  pilots = [];
  const needed = events.flatMap(
    ({ description }) => description.match(/needed (\d+)/)?.[1] ?? [],
  );
  expect(needed.map(Number)).toEqual([
    20 + technicianTarget(green),
    20 + technicianTarget(elite),
  ]);
});

it('leaves no armor where the new design has none', () => {
  const order = makeOrder({ estimatedHours: 8 });
  const design = order.targetDesign!;
  const limits = (center: number, left: number) => ({
    unitId: 'unit-1',
    maxArmorPerLocation: { center_torso: center, left_arm: left },
    maxStructurePerLocation: {},
    maxAmmoPerBin: {},
  });
  const { campaign } = refitProcessor.process(
    {
      ...makeCampaign([
        { ...order, targetDesign: { ...design, limits: limits(16, 0) } },
      ]),
      unitCombatStates: {
        'unit-1': createInitialCombatState({
          unitId: 'unit-1',
          armorPerLocation: { center_torso: 10, left_arm: 10 },
          structurePerLocation: {},
        }),
      },
      unitMaxStates: { 'unit-1': limits(10, 10) },
    },
    TEST_DATE,
  );
  expect(campaign.unitCombatStates['unit-1'].currentArmorPerLocation).toEqual({
    center_torso: 16,
    left_arm: 0,
  });
});
