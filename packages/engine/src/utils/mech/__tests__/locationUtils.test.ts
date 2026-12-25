/**
 * Location Utilities Tests
 *
 * Tests for mech location shorthands.
 */

import { getLocationShorthand } from '../locationUtils';

// =============================================================================
// getLocationShorthand Tests
// =============================================================================

describe('getLocationShorthand', () => {
  it('should return correct shorthand for standard biped locations', () => {
    expect(getLocationShorthand('Head')).toBe('HD');
    expect(getLocationShorthand('Center Torso')).toBe('CT');
    expect(getLocationShorthand('Left Torso')).toBe('LT');
    expect(getLocationShorthand('Right Torso')).toBe('RT');
    expect(getLocationShorthand('Left Arm')).toBe('LA');
    expect(getLocationShorthand('Right Arm')).toBe('RA');
    expect(getLocationShorthand('Left Leg')).toBe('LL');
    expect(getLocationShorthand('Right Leg')).toBe('RL');
  });

  it('should return correct shorthand for quad mech locations', () => {
    expect(getLocationShorthand('Front Left Leg')).toBe('FLL');
    expect(getLocationShorthand('Front Right Leg')).toBe('FRL');
    expect(getLocationShorthand('Rear Left Leg')).toBe('RLL');
    expect(getLocationShorthand('Rear Right Leg')).toBe('RRL');
  });

  it('should return original string for unknown locations', () => {
    expect(getLocationShorthand('Unknown Location')).toBe('Unknown Location');
    expect(getLocationShorthand('Custom')).toBe('Custom');
    expect(getLocationShorthand('')).toBe('');
  });
});
