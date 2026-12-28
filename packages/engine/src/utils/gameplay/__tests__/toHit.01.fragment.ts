import { describe, expect, it } from '@jest/globals';

import { createBaseModifier } from './toHit.test-helpers';

describe('createBaseModifier', () => {
  it('should create the base gunnery modifier', () => {
    expect(createBaseModifier(4)).toMatchObject({
      value: 4,
      name: 'Gunnery Skill',
      source: 'base',
    });
  });

  it('should include gunnery value in description', () => {
    const modifier = createBaseModifier(5);
    expect(modifier.description).toContain('5');
  });
});
