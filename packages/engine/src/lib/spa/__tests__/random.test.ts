/**
 * Tests for the random SPA picker.
 */

import { getEligibleSPAs, pickRandomSPA, rollVeteranAbility } from '../random';

describe('getEligibleSPAs', () => {
  it('excludes flaws by default', () => {
    const pool = getEligibleSPAs();
    expect(pool.every((spa) => !spa.isFlaw)).toBe(true);
  });

  it('excludes origin-only abilities by default', () => {
    const pool = getEligibleSPAs();
    expect(pool.every((spa) => !spa.isOriginOnly)).toBe(true);
  });

  it('excludes abilities with null xpCost by default', () => {
    const pool = getEligibleSPAs();
    expect(pool.every((spa) => spa.xpCost !== null)).toBe(true);
  });

  it('includes flaws when includeFlaws is true', () => {
    const pool = getEligibleSPAs({ includeFlaws: true });
    expect(pool.some((spa) => spa.isFlaw)).toBe(true);
  });
});

describe('pickRandomSPA', () => {
  it('returns a deterministic choice for a given random() value', () => {
    // A stable 0 pins the choice to pool[0].
    const deterministicRandom = () => 0;
    const first = pickRandomSPA(deterministicRandom);
    expect(first).not.toBeNull();
    const second = pickRandomSPA(deterministicRandom);
    expect(second?.id).toBe(first?.id);
  });

  it('different random values return different SPAs', () => {
    const a = pickRandomSPA(() => 0);
    const b = pickRandomSPA(() => 0.9999);
    expect(a?.id).not.toBe(b?.id);
  });

  it('never returns a flaw by default', () => {
    // Sample a range of random values; none should produce a flaw.
    for (let i = 0; i < 20; i++) {
      const r = i / 20;
      const spa = pickRandomSPA(() => r);
      expect(spa?.isFlaw).toBe(false);
    }
  });

  it('never returns an origin-only ability by default', () => {
    for (let i = 0; i < 20; i++) {
      const r = i / 20;
      const spa = pickRandomSPA(() => r);
      expect(spa?.isOriginOnly).toBe(false);
    }
  });

  it('respects a custom catalog', () => {
    const onlyOne = getEligibleSPAs()
      .filter((s) => s.category === 'gunnery')
      .slice(0, 1);
    const spa = pickRandomSPA(() => 0.5, { catalog: onlyOne });
    expect(spa?.id).toBe(onlyOne[0].id);
  });

  it('returns null when the pool is empty', () => {
    const spa = pickRandomSPA(() => 0.5, { catalog: [] });
    expect(spa).toBeNull();
  });
});

describe('rolled abilities', () => {
  /** Every ability a veteran with `owned` can gain; 0 rolls a flaw first. */
  const gains = (owned: readonly string[]) =>
    new Set(
      [0, 0.5].flatMap((kind) =>
        Array.from({ length: 200 }, (_, step) => {
          const rolls = [kind, step / 200];
          return rollVeteranAbility(() => rolls.shift()!, owned)?.id;
        }),
      ),
    );

  it('can give a veteran Fit, Unfit or Hypochondriac', () => {
    const ids = gains([]);
    for (const id of ['atow_fit', 'flaw_unfit', 'unofficial_hypochondriac'])
      expect(ids).toContain(id);
  });

  it('never gives a veteran the opposite of what they have', () => {
    expect(gains(['atow_fit'])).not.toContain('flaw_unfit');
    expect(gains(['flaw_unfit'])).not.toContain('atow_fit');
  });

  it('never rolls Edge, which a pilot only buys', () => {
    expect(
      getEligibleSPAs({ includeOriginOnly: true }).filter(
        (spa) => spa.category === 'edge',
      ),
    ).toEqual([]);
  });
});
