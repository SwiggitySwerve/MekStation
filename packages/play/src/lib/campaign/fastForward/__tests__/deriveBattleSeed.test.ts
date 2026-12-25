/**
 * `deriveBattleSeed` — proves the per-battle engine seed is a pure
 * function of the campaign's resolved seed and the scenario's stable id,
 * with no wall-clock input, per design D4 (task 3.1).
 */

import { describe, expect, it } from '@jest/globals';

import { deriveBattleSeed } from '../deriveBattleSeed';

describe('deriveBattleSeed', () => {
  it('is deterministic: same inputs yield the same seed', () => {
    const first = deriveBattleSeed(
      0x5eed1234,
      'scn-contract-1-3025-06-13-force-1',
    );
    const second = deriveBattleSeed(
      0x5eed1234,
      'scn-contract-1-3025-06-13-force-1',
    );
    expect(first).toBe(second);
  });

  it('produces distinct seeds for distinct scenario ids under the same campaign seed', () => {
    const campaignSeed = 0x5eed1234;
    const a = deriveBattleSeed(
      campaignSeed,
      'scn-contract-1-3025-06-13-force-1',
    );
    const b = deriveBattleSeed(
      campaignSeed,
      'scn-contract-1-3025-06-13-force-2',
    );
    expect(a).not.toBe(b);
  });

  it('produces distinct seeds for distinct campaign seeds under the same scenario id', () => {
    const scenarioId = 'scn-contract-1-3025-06-13-force-1';
    const a = deriveBattleSeed(1, scenarioId);
    const b = deriveBattleSeed(2, scenarioId);
    expect(a).not.toBe(b);
  });

  it('returns an unsigned 32-bit integer', () => {
    const seed = deriveBattleSeed(0xffffffff, 'scn-x');
    expect(Number.isInteger(seed)).toBe(true);
    expect(seed).toBeGreaterThanOrEqual(0);
    expect(seed).toBeLessThanOrEqual(0xffffffff);
  });
});
