/**
 * Tests for Base Event Interfaces
 */

// Jest globals are available
import { EventCategory } from '../BaseEventInterfaces';

describe('EventCategory', () => {
  it('should have all expected categories', () => {
    expect(EventCategory.Game).toBe('game');
    expect(EventCategory.Campaign).toBe('campaign');
    expect(EventCategory.Pilot).toBe('pilot');
    expect(EventCategory.Repair).toBe('repair');
    expect(EventCategory.Award).toBe('award');
    expect(EventCategory.Meta).toBe('meta');
  });
});
