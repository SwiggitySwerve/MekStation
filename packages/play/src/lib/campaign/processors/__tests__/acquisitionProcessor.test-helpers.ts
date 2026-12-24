/* oxlint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment */
import { describe, it, expect, beforeEach } from '@jest/globals';

import type {
  IAcquisitionRequest,
  IShoppingList,
} from '@/types/campaign/acquisition/acquisitionTypes';
import type { ICampaign } from '@/types/campaign/Campaign';

import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CampaignType } from '@/types/campaign/CampaignType';
import { Money } from '@/types/campaign/Money';

import { createShoppingList } from '../../acquisition/shoppingList';
import { addCampaignDays } from '../../campaignCalendar';
import { DayPhase, _resetDayPipeline } from '../../dayPipeline';
import {
  acquisitionProcessor,
  registerAcquisitionProcessor,
} from '../acquisitionProcessor';

// =============================================================================
// Test Helpers
// =============================================================================

function createTestCampaign(
  overrides?: Partial<ICampaign> & { shoppingList?: IShoppingList },
): ICampaign & { shoppingList: IShoppingList } {
  const baseDate = new Date('3025-01-15');
  const { shoppingList, ...campaignOverrides } = overrides || {};

  const campaign: ICampaign = {
    id: 'test-campaign',
    name: 'Test Campaign',
    currentDate: baseDate,
    factionId: 'davion',
    forces: new Map(),
    rootForceId: 'root',
    missions: new Map(),
    finances: {
      transactions: [],
      balance: new Money(100000),
    },
    factionStandings: {},
    options: {
      ...createDefaultCampaignOptions(),
      useAcquisitionSystem: true,
      // The fixed odds; who looks is tested in acquisitionPartSearch.test.ts.
      partSearchSkill: 'nobody',
    },
    createdAt: '3025-01-01T00:00:00Z',
    updatedAt: '3025-01-15T00:00:00Z',
    // Per canonicalize-unit-combat-state PR-A: required ICampaign field.
    unitCombatStates: {},
    ...campaignOverrides,
    campaignType: CampaignType.MERCENARY,
  };

  // oxlint-disable-next-line @typescript-eslint/no-unsafe-return
  return {
    ...campaign,
    shoppingList: shoppingList || createShoppingList(),
    // oxlint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

function createPendingRequest(
  overrides?: Partial<IAcquisitionRequest>,
): IAcquisitionRequest {
  return {
    id: 'req-001',
    partId: 'part-001',
    partName: 'Autocannon/20',
    quantity: 1,
    availability: AvailabilityRating.D,
    isConsumable: false,
    status: 'pending',
    attempts: 0,
    ...overrides,
  };
}

function createInTransitRequest(
  overrides?: Partial<IAcquisitionRequest>,
): IAcquisitionRequest {
  const baseDate = new Date('3025-01-15');
  const deliveryDate = new Date(baseDate.getTime() - 5 * 24 * 60 * 60 * 1000);
  return {
    id: 'req-002',
    partId: 'part-002',
    partName: 'Medium Laser',
    quantity: 2,
    availability: AvailabilityRating.C,
    isConsumable: false,
    status: 'in_transit',
    orderedDate: '3025-01-10T00:00:00Z',
    deliveryDate: deliveryDate.toISOString(),
    attempts: 1,
    lastAttemptDate: '3025-01-10T00:00:00Z',
    ...overrides,
  };
}

// =============================================================================
// Configuration Tests
// =============================================================================

describe('acquisitionProcessor', () => {
  it('preserves the legacy missing-items guard without consuming random values', () => {
    const shoppingList = createShoppingList();
    Reflect.deleteProperty(shoppingList, 'items');
    const campaign = createTestCampaign({ shoppingList });
    const random = jest.fn(() => 0);
    const result = acquisitionProcessor.process(
      campaign,
      campaign.currentDate,
      random,
    );
    expect(result.campaign).toBe(campaign);
    expect(result.events).toEqual([]);
    expect(random).not.toHaveBeenCalled();
  });

  it('retains failed requests and retries on day seven without a retry limit', () => {
    const start = new Date(3025, 0, 15);
    let campaign = createTestCampaign({
      currentDate: start,
      shoppingList: { items: [createPendingRequest()] },
    });
    for (let cycle = 0; cycle < 12; cycle += 1) {
      const date = addCampaignDays(start, cycle * 7);
      const failure = acquisitionProcessor.process(campaign, date, () => 0);
      expect(failure.campaign.shoppingList?.items[0]).toMatchObject({
        status: 'pending',
        attempts: cycle + 1,
        lastAttemptDate: date.toISOString(),
      });
      expect(failure.events).toHaveLength(1);
      const shoppingList = failure.campaign.shoppingList;
      if (!shoppingList)
        throw new Error('acquisition list missing after failure');
      campaign = { ...failure.campaign, shoppingList };
      for (let day = 0; day < 7; day += 1) {
        const random = jest.fn(() => 0.99);
        const skipped = acquisitionProcessor.process(
          campaign,
          addCampaignDays(date, day),
          random,
        );
        expect(random).not.toHaveBeenCalled();
        expect(skipped.events).toHaveLength(0);
        expect(skipped.campaign.shoppingList).toEqual(campaign.shoppingList);
      }
    }
    const success = acquisitionProcessor.process(
      campaign,
      addCampaignDays(start, 84),
      () => 0.99,
    );
    expect(success.campaign.shoppingList?.items[0]).toMatchObject({
      status: 'in_transit',
      attempts: 13,
    });
    const deliveryDate = success.campaign.shoppingList?.items[0].deliveryDate;
    if (!deliveryDate)
      throw new Error('successful acquisition has no delivery date');
    const arrival = new Date(deliveryDate);
    const delivered = acquisitionProcessor.process(success.campaign, arrival);
    expect(delivered.campaign.partsInventory).toHaveLength(1);
    expect(
      acquisitionProcessor.process(delivered.campaign, arrival).events,
    ).toHaveLength(0);
  });

  it('repairs colliding in-transit request IDs before independent deliveries', () => {
    const campaign = createTestCampaign({
      shoppingList: {
        items: [
          createInTransitRequest({ id: 'collision', quantity: 2 }),
          createInTransitRequest({ id: 'collision', quantity: 3 }),
        ],
      },
    });
    const result = acquisitionProcessor.process(campaign, campaign.currentDate);
    expect(
      new Set(result.campaign.shoppingList?.items.map((item) => item.id)).size,
    ).toBe(2);
    expect(
      result.campaign.partsInventory?.map((item) => item.quantity),
    ).toEqual([2, 3]);
    expect(
      acquisitionProcessor.process(result.campaign, campaign.currentDate)
        .events,
    ).toHaveLength(0);
  });

  beforeEach(() => {
    _resetDayPipeline();
  });

  describe('configuration', () => {
    it('should have correct id', () => {
      expect(acquisitionProcessor.id).toBe('acquisition');
    });

    it('should run in EVENTS phase', () => {
      expect(acquisitionProcessor.phase).toBe(DayPhase.EVENTS);
    });

    it('should have displayName', () => {
      expect(acquisitionProcessor.displayName).toBe('Acquisition');
    });
  });

  // ==========================================================================
  // Acquisition system off
  // ==========================================================================

  describe('with the acquisition system off', () => {
    it.each([false, undefined])(
      'ships a pending order without a roll or retry wait when the option is %s',
      (useAcquisitionSystem) => {
        const campaign = createTestCampaign({
          options: {
            ...createDefaultCampaignOptions(),
            useAcquisitionSystem,
          },
          shoppingList: {
            items: [
              createPendingRequest({
                attempts: 3,
                lastAttemptDate: new Date('3025-01-15').toISOString(),
              }),
            ],
          },
        });
        // The lowest die would fail any availability roll.
        const random = jest.fn(() => 0);

        const result = acquisitionProcessor.process(
          campaign,
          campaign.currentDate,
          random,
        );

        expect(result.campaign.shoppingList?.items[0].status).toBe(
          'in_transit',
        );
        expect(result.events.map((event) => event.data?.eventType)).toEqual([
          'acquisition_success',
        ]);
        // The one draw is the transit time.
        expect(random).toHaveBeenCalledTimes(1);
      },
    );

    it('returns the same campaign when there are no orders', () => {
      const campaign = createTestCampaign({
        options: createDefaultCampaignOptions(),
      });

      const result = acquisitionProcessor.process(
        campaign,
        campaign.currentDate,
      );

      expect(result.campaign).toBe(campaign);
      expect(result.events).toHaveLength(0);
    });
  });

  // ==========================================================================
  // Empty Shopping List
  // ==========================================================================

  describe('empty shopping list', () => {
    it('should handle empty shopping list', () => {
      const campaign = createTestCampaign({
        shoppingList: createShoppingList(),
      });

      const result = acquisitionProcessor.process(
        campaign,
        campaign.currentDate,
      );

      expect(result.campaign.shoppingList!.items).toHaveLength(0);
      expect(result.events).toHaveLength(0);
    });
  });

  // ==========================================================================
  // Pending Acquisitions
  // ==========================================================================

  describe('pending acquisitions', () => {
    it('should attempt pending acquisitions', () => {
      const request = createPendingRequest();
      const campaign = createTestCampaign({
        shoppingList: {
          items: [request],
        },
      });

      const result = acquisitionProcessor.process(
        campaign,
        campaign.currentDate,
      );

      // A failed roll stays pending, but still records the attempt.
      const updatedRequest = result.campaign.shoppingList!.items[0];
      expect(updatedRequest.attempts).toBe(1);
    });

    it('should emit event on successful acquisition roll', () => {
      const request = createPendingRequest();
      const campaign = createTestCampaign({
        shoppingList: {
          items: [request],
        },
      });

      // Use deterministic random for guaranteed success (roll 12 vs TN 8)
      const deterministicRandom = () => 1; // Will roll 6+6=12
      const result = acquisitionProcessor.process(
        campaign,
        campaign.currentDate,
        deterministicRandom,
      );

      const successEvents = result.events.filter(
        (e) =>
          e.type === 'acquisition' &&
          e.data?.eventType === 'acquisition_success',
      );
      expect(successEvents.length).toBeGreaterThan(0);
    });

    it('should emit event on failed acquisition roll', () => {
      const request = createPendingRequest();
      const campaign = createTestCampaign({
        shoppingList: {
          items: [request],
        },
      });

      // Use deterministic random for guaranteed failure (roll 2 vs TN 8)
      const deterministicRandom = () => 0; // Will roll 1+1=2
      const result = acquisitionProcessor.process(
        campaign,
        campaign.currentDate,
        deterministicRandom,
      );

      const failureEvents = result.events.filter(
        (e) =>
          e.type === 'acquisition' &&
          e.data?.eventType === 'acquisition_failure',
      );
      expect(failureEvents.length).toBeGreaterThan(0);
    });

    it('should set status to in_transit on successful roll', () => {
      const request = createPendingRequest();
      const campaign = createTestCampaign({
        currentDate: new Date('3025-01-01'),
        shoppingList: {
          items: [request],
        },
      });

      const deterministicRandom = () => 1; // Guaranteed success
      const result = acquisitionProcessor.process(
        campaign,
        campaign.currentDate,
        deterministicRandom,
      );

      // oxlint-disable-next-line @typescript-eslint/no-explicit-any
      const updatedRequest = (result.campaign as any).shoppingList.items[0];
      expect(updatedRequest.status).toBe('in_transit');
    });

    it('should keep status pending on failed roll', () => {
      const request = createPendingRequest();
      const campaign = createTestCampaign({
        shoppingList: {
          items: [request],
        },
      });

      const deterministicRandom = () => 0; // Guaranteed failure
      const result = acquisitionProcessor.process(
        campaign,
        campaign.currentDate,
        deterministicRandom,
      );

      const updatedRequest = result.campaign.shoppingList!.items[0];
      expect(updatedRequest.status).toBe('pending');
    });

    it('should set deliveryDate on successful roll', () => {
      const request = createPendingRequest();
      const campaign = createTestCampaign({
        shoppingList: {
          items: [request],
        },
      });

      const deterministicRandom = () => 1; // Guaranteed success
      const result = acquisitionProcessor.process(
        campaign,
        campaign.currentDate,
        deterministicRandom,
      );

      const updatedRequest = result.campaign.shoppingList!.items[0];
      expect(updatedRequest.deliveryDate).toBeDefined();
      expect(updatedRequest.deliveryDate).not.toBe('');
    });

    it('should increment attempts on roll attempt', () => {
      const request = createPendingRequest({ attempts: 0 });
      const campaign = createTestCampaign({
        shoppingList: {
          items: [request],
        },
      });

      const deterministicRandom = () => 1;
      const result = acquisitionProcessor.process(
        campaign,
        campaign.currentDate,
        deterministicRandom,
      );

      const updatedRequest = result.campaign.shoppingList!.items[0];
      expect(updatedRequest.attempts).toBe(1);
    });

    it('should set lastAttemptDate on roll attempt', () => {
      const request = createPendingRequest();
      const campaign = createTestCampaign({
        shoppingList: {
          items: [request],
        },
      });

      const deterministicRandom = () => 1;
      const result = acquisitionProcessor.process(
        campaign,
        campaign.currentDate,
        deterministicRandom,
      );

      const updatedRequest = result.campaign.shoppingList!.items[0];
      expect(updatedRequest.lastAttemptDate).toBeDefined();
    });

    it('should process multiple pending requests', () => {
      const req1 = createPendingRequest({ id: 'req-1' });
      const req2 = createPendingRequest({ id: 'req-2' });
      const campaign = createTestCampaign({
        shoppingList: {
          items: [req1, req2],
        },
      });

      const deterministicRandom = () => 1;
      const result = acquisitionProcessor.process(
        campaign,
        campaign.currentDate,
        deterministicRandom,
      );

      expect(result.campaign.shoppingList!.items).toHaveLength(2);
      expect(result.campaign.shoppingList!.items[0].status).not.toBe('pending');
      expect(result.campaign.shoppingList!.items[1].status).not.toBe('pending');
    });
  });

  // ==========================================================================
  // Deliveries
  // ==========================================================================

  describe('deliveries', () => {
    it('should deliver items when deliveryDate is reached', () => {
      const pastDate = new Date('3025-01-10');
      const request = createInTransitRequest({
        deliveryDate: pastDate.toISOString(),
      });
      const campaign = createTestCampaign({
        currentDate: new Date('3025-01-15'),
        shoppingList: {
          items: [request],
        },
      });

      const result = acquisitionProcessor.process(
        campaign,
        campaign.currentDate,
      );

      const updatedRequest = result.campaign.shoppingList!.items[0];
      expect(updatedRequest.status).toBe('delivered');
    });

    it('should emit delivery event when item arrives', () => {
      const pastDate = new Date('3025-01-10');
      const request = createInTransitRequest({
        deliveryDate: pastDate.toISOString(),
      });
      const campaign = createTestCampaign({
        currentDate: new Date('3025-01-15'),
        shoppingList: {
          items: [request],
        },
      });

      const result = acquisitionProcessor.process(
        campaign,
        campaign.currentDate,
      );

      const deliveryEvents = result.events.filter(
        (e) => e.type === 'acquisition' && e.data?.eventType === 'delivery',
      );
      expect(deliveryEvents.length).toBeGreaterThan(0);
    });

    it('should materialize delivered parts into the campaign warehouse', () => {
      const request = createInTransitRequest({
        id: 'req-medium-laser',
        partId: 'medium-laser',
        partName: 'Medium Laser',
        quantity: 2,
        deliveryDate: new Date('3025-01-10').toISOString(),
      });
      const campaign = createTestCampaign({
        currentDate: new Date('3025-01-15'),
        shoppingList: {
          items: [request],
        },
      });

      const result = acquisitionProcessor.process(
        campaign,
        campaign.currentDate,
      );
      const updated = result.campaign as ICampaign & {
        readonly partsInventory?: readonly {
          readonly inventoryId: string;
          readonly partId: string;
          readonly partName: string;
          readonly quantity: number;
          readonly source: string;
        }[];
      };

      expect(updated.partsInventory).toEqual([
        expect.objectContaining({
          inventoryId: 'acquisition-req-medium-laser',
          partId: 'medium-laser',
          partName: 'Medium Laser',
          quantity: 2,
          source: 'acquisition',
        }),
      ]);
    });

    it('should not deliver items when deliveryDate is in future', () => {
      const futureDate = new Date('3025-02-15');
      const request = createInTransitRequest({
        deliveryDate: futureDate.toISOString(),
      });
      const campaign = createTestCampaign({
        currentDate: new Date('3025-01-15'),
        shoppingList: {
          items: [request],
        },
      });

      const result = acquisitionProcessor.process(
        campaign,
        campaign.currentDate,
      );

      const updatedRequest = result.campaign.shoppingList!.items[0];
      expect(updatedRequest.status).toBe('in_transit');
    });

    it('should deliver items when deliveryDate equals currentDate', () => {
      const currentDate = new Date('3025-01-15');
      const request = createInTransitRequest({
        deliveryDate: currentDate.toISOString(),
      });
      const campaign = createTestCampaign({
        currentDate,
        shoppingList: {
          items: [request],
        },
      });

      const result = acquisitionProcessor.process(
        campaign,
        campaign.currentDate,
      );

      const updatedRequest = result.campaign.shoppingList!.items[0];
      expect(updatedRequest.status).toBe('delivered');
    });

    it('should process multiple in-transit requests', () => {
      const pastDate = new Date('3025-01-10');
      const req1 = createInTransitRequest({
        id: 'req-1',
        deliveryDate: pastDate.toISOString(),
      });
      const req2 = createInTransitRequest({
        id: 'req-2',
        deliveryDate: pastDate.toISOString(),
      });
      const campaign = createTestCampaign({
        currentDate: new Date('3025-01-15'),
        shoppingList: {
          items: [req1, req2],
        },
      });

      const result = acquisitionProcessor.process(
        campaign,
        campaign.currentDate,
      );

      expect(result.campaign.shoppingList!.items[0].status).toBe('delivered');
      expect(result.campaign.shoppingList!.items[1].status).toBe('delivered');
    });
  });

  // ==========================================================================
  // Mixed Requests
  // ==========================================================================

  describe('mixed requests', () => {
    it('should process pending and in-transit requests together', () => {
      const pending = createPendingRequest({ id: 'pending-1' });
      const inTransit = createInTransitRequest({
        id: 'transit-1',
        deliveryDate: new Date('3025-01-10').toISOString(),
      });
      const campaign = createTestCampaign({
        currentDate: new Date('3025-01-15'),
        shoppingList: {
          items: [pending, inTransit],
        },
      });

      const deterministicRandom = () => 1;
      const result = acquisitionProcessor.process(
        campaign,
        campaign.currentDate,
        deterministicRandom,
      );

      expect(result.campaign.shoppingList!.items).toHaveLength(2);
      expect(result.campaign.shoppingList!.items[0].status).not.toBe('pending');
      expect(result.campaign.shoppingList!.items[1].status).toBe('delivered');
    });

    it('should emit multiple event types', () => {
      const pending = createPendingRequest({ id: 'pending-1' });
      const inTransit = createInTransitRequest({
        id: 'transit-1',
        deliveryDate: new Date('3025-01-10').toISOString(),
      });
      const campaign = createTestCampaign({
        currentDate: new Date('3025-01-15'),
        shoppingList: {
          items: [pending, inTransit],
        },
      });

      const deterministicRandom = () => 1;
      const result = acquisitionProcessor.process(
        campaign,
        campaign.currentDate,
        deterministicRandom,
      );

      expect(result.events.length).toBeGreaterThan(0);
      const eventTypes = result.events.map((e) => e.data?.eventType);
      expect(eventTypes).toContain('acquisition_success');
      expect(eventTypes).toContain('delivery');
    });
  });

  // ==========================================================================
  // Event Structure
  // ==========================================================================

  describe('event structure', () => {
    it('should emit events with type=acquisition', () => {
      const request = createPendingRequest();
      const campaign = createTestCampaign({
        shoppingList: {
          items: [request],
        },
      });

      const deterministicRandom = () => 1;
      const result = acquisitionProcessor.process(
        campaign,
        campaign.currentDate,
        deterministicRandom,
      );

      const acquisitionEvents = result.events.filter(
        (e) => e.type === 'acquisition',
      );
      expect(acquisitionEvents.length).toBeGreaterThan(0);
    });

    it('should include request details in event data', () => {
      const request = createPendingRequest();
      const campaign = createTestCampaign({
        shoppingList: {
          items: [request],
        },
      });

      const deterministicRandom = () => 1;
      const result = acquisitionProcessor.process(
        campaign,
        campaign.currentDate,
        deterministicRandom,
      );

      const successEvent = result.events.find(
        (e) => e.data?.eventType === 'acquisition_success',
      );
      expect(successEvent?.data?.requestId).toBe(request.id);
      expect(successEvent?.data?.partName).toBe(request.partName);
    });

    it('should have proper event severity', () => {
      const request = createPendingRequest();
      const campaign = createTestCampaign({
        shoppingList: {
          items: [request],
        },
      });

      const deterministicRandom = () => 1;
      const result = acquisitionProcessor.process(
        campaign,
        campaign.currentDate,
        deterministicRandom,
      );

      const acquisitionEvents = result.events.filter(
        (e) => e.type === 'acquisition',
      );
      acquisitionEvents.forEach((event) => {
        expect(['info', 'warning', 'critical']).toContain(event.severity);
      });
    });

    it('should have description in events', () => {
      const request = createPendingRequest();
      const campaign = createTestCampaign({
        shoppingList: {
          items: [request],
        },
      });

      const deterministicRandom = () => 1;
      const result = acquisitionProcessor.process(
        campaign,
        campaign.currentDate,
        deterministicRandom,
      );

      const acquisitionEvents = result.events.filter(
        (e) => e.type === 'acquisition',
      );
      acquisitionEvents.forEach((event) => {
        expect(event.description).toBeDefined();
        expect(event.description.length).toBeGreaterThan(0);
      });
    });
  });

  // ==========================================================================
  // Registration
  // ==========================================================================

  describe('registration', () => {
    it('should register processor with pipeline', () => {
      // oxlint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-call
      const pipeline = require('../../dayPipeline').getDayPipeline();
      registerAcquisitionProcessor();

      // oxlint-disable-next-line @typescript-eslint/no-unsafe-call
      const processors = pipeline.getProcessors();
      // oxlint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-explicit-any
      const registered = processors.find((p: any) => p.id === 'acquisition');
      expect(registered).toBeDefined();
    });
  });

  // ==========================================================================
  // Immutability
  // ==========================================================================

  describe('immutability', () => {
    it('should not mutate original campaign', () => {
      const request = createPendingRequest();
      const campaign = createTestCampaign({
        shoppingList: {
          items: [request],
        },
      });

      const originalStatus = campaign.shoppingList.items[0].status;
      const deterministicRandom = () => 1;
      acquisitionProcessor.process(
        campaign,
        campaign.currentDate,
        deterministicRandom,
      );

      expect(campaign.shoppingList.items[0].status).toBe(originalStatus);
    });

    it('should return new campaign object', () => {
      const campaign = createTestCampaign({
        shoppingList: {
          items: [createPendingRequest()],
        },
      });

      const deterministicRandom = () => 1;
      const result = acquisitionProcessor.process(
        campaign,
        campaign.currentDate,
        deterministicRandom,
      );

      expect(result.campaign).not.toBe(campaign);
    });
  });
});
