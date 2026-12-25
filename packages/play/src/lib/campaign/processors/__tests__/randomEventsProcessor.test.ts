import { describe, it, expect } from '@jest/globals';

import { createCampaign } from '@/types/campaign/Campaign';
import { MissionStatus } from '@/types/campaign/enums';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import { createPaymentTerms } from '@/types/campaign/PaymentTerms';

import { campaignDayStores } from '../../__tests__/campaignDayStores.test-helpers';
import { isPrisonerEventDay } from '../../events/prisoner/prisonerEventProcessor';
import { createRandomEventsProcessor } from '../randomEventsProcessor';

const randomEventsProcessor = createRandomEventsProcessor(campaignDayStores);

describe('randomEventsProcessor', () => {
  it('should return no events when useRandomEvents is false', () => {
    const campaign = createCampaign('Test', 'merc', { useRandomEvents: false });
    const result = randomEventsProcessor.process(
      campaign,
      new Date('3025-01-01'),
    );
    expect(result.events).toHaveLength(0);
    expect(result.campaign).toBe(campaign);
  });

  it('should produce life events on celebration dates', () => {
    const campaign = createCampaign('Test', 'merc', {
      useRandomEvents: true,
      useLifeEvents: true,
    });
    const result = randomEventsProcessor.process(
      campaign,
      new Date('3025-01-01T00:00:00Z'),
    );
    const lifeEvents = result.events.filter(
      (e) => e.type === 'random_event_life',
    );
    expect(lifeEvents.length).toBeGreaterThanOrEqual(1);
  });

  it('should not produce life events when useLifeEvents is false', () => {
    const campaign = createCampaign('Test', 'merc', {
      useRandomEvents: true,
      useLifeEvents: false,
    });
    const result = randomEventsProcessor.process(
      campaign,
      new Date('3025-01-01T00:00:00Z'),
    );
    const lifeEvents = result.events.filter(
      (e) => e.type === 'random_event_life',
    );
    expect(lifeEvents).toHaveLength(0);
  });

  it.each([true, false])(
    'gives prisoner events on a check day only with usePrisonerEvents %p',
    (usePrisonerEvents) => {
      const contract = createContract({
        id: 'contract-1',
        name: 'Raid',
        employerId: 'Davion',
        targetId: 'Liao',
        status: MissionStatus.ACTIVE,
        paymentTerms: createPaymentTerms({
          basePayment: new Money(0),
          successPayment: new Money(0),
          partialPayment: new Money(0),
          failurePayment: new Money(0),
        }),
      });
      // Far more prisoners than the guards can hold, so a check always reports.
      const campaign = {
        ...createCampaign('Test', 'merc', {
          useRandomEvents: true,
          usePrisonerEvents,
        }),
        missions: new Map([[contract.id, contract]]),
        prisoners: Array.from({ length: 150 }, (_, index) => ({
          id: `p${index}`,
          name: `Captive ${index}`,
          faction: 'Liao',
          capturedOn: '3025-01-02',
          matchId: 'match-1',
          contractId: 'contract-1',
          willingToDefect: false,
        })),
      };
      const checkDay = new Date('3025-01-10T00:00:00Z');
      expect(isPrisonerEventDay(checkDay)).toBe(true);

      const result = randomEventsProcessor.process(campaign, checkDay);
      const prisonerEvents = result.events.filter(
        (e) => e.type === 'random_event_prisoner',
      );

      expect(prisonerEvents.length > 0).toBe(usePrisonerEvents);
    },
  );

  it('should return campaign unchanged (no side effects)', () => {
    const campaign = createCampaign('Test', 'merc', { useRandomEvents: true });
    const result = randomEventsProcessor.process(
      campaign,
      new Date('3025-06-15T00:00:00Z'),
    );
    expect(result.campaign).toBe(campaign);
  });

  it('should produce Gray Monday events on correct dates when enabled', () => {
    const campaign = createCampaign('Test', 'merc', {
      useRandomEvents: true,
      simulateGrayMonday: true,
    });
    const result = randomEventsProcessor.process(
      campaign,
      new Date('3132-08-03T00:00:00Z'),
    );
    const historicalEvents = result.events.filter(
      (e) => e.type === 'random_event_historical',
    );
    expect(historicalEvents.length).toBeGreaterThanOrEqual(1);
  });

  it('should not produce Gray Monday events when simulateGrayMonday is false', () => {
    const campaign = createCampaign('Test', 'merc', {
      useRandomEvents: true,
      simulateGrayMonday: false,
    });
    const result = randomEventsProcessor.process(
      campaign,
      new Date('3132-08-03T00:00:00Z'),
    );
    const historicalEvents = result.events.filter(
      (e) => e.type === 'random_event_historical',
    );
    expect(historicalEvents).toHaveLength(0);
  });

  it('should map event severity correctly', () => {
    const campaign = createCampaign('Test', 'merc', {
      useRandomEvents: true,
      simulateGrayMonday: true,
    });
    const result = randomEventsProcessor.process(
      campaign,
      new Date('3132-08-09T00:00:00Z'),
    );
    const critical = result.events.filter((e) => e.severity === 'critical');
    expect(critical.length).toBeGreaterThanOrEqual(1);
  });
});
