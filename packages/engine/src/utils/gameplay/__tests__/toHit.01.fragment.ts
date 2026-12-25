import { describe, expect, it } from '@jest/globals';

import { createBaseModifier } from './toHit.test-helpers';

// =============================================================================
// PROBABILITY_TABLE Constant Tests
// =============================================================================

// =============================================================================
// createBaseModifier Tests
// =============================================================================

describe('createBaseModifier', () => {
  it('should create modifier with correct gunnery value', () => {
    const modifier = createBaseModifier(4);
    expect(modifier.value).toBe(4);
  });

  it('should set name to "Gunnery Skill"', () => {
    const modifier = createBaseModifier(4);
    expect(modifier.name).toBe('Gunnery Skill');
  });

  it('should set source to "base"', () => {
    const modifier = createBaseModifier(4);
    expect(modifier.source).toBe('base');
  });

  it('should include gunnery value in description', () => {
    const modifier = createBaseModifier(5);
    expect(modifier.description).toContain('5');
  });
});
