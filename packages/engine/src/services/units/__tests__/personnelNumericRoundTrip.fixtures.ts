import { createHash } from 'node:crypto';

import personnelValidityFixtures from '../handlers/__tests__/fixtures/personnel-validity.json';
import battleArmorManipulatorFixtures from './fixtures/battle-armor-manipulators.pinned.json';

export interface PinnedBlkFixture {
  readonly path: string;
  readonly sha256: string;
  readonly blk: string;
}

export interface TermDelta {
  readonly key: string;
  readonly before: number | undefined;
  readonly after: number | undefined;
}

export function sha256Hex(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

export function getPinnedBattleArmorFixture(suffix: string): PinnedBlkFixture {
  const row = battleArmorManipulatorFixtures.fixtures.find((entry) =>
    entry.path.endsWith(suffix),
  );
  if (!row) {
    throw new Error(`Missing pinned Battle Armor BLK fixture: ${suffix}`);
  }
  return { path: row.path, sha256: row.sha256, blk: row.blk };
}

export function getPinnedInfantryFixture(suffix: string): PinnedBlkFixture {
  const row = personnelValidityFixtures.rows.find((entry) =>
    entry.path.endsWith(suffix),
  );
  if (!row) {
    throw new Error(`Missing pinned Infantry BLK fixture: ${suffix}`);
  }
  return { path: row.path, sha256: row.sha256, blk: row.content };
}

/**
 * Return every changed additive numeric term in deterministic key order so
 * regressions identify the first diverging term directly.
 */
export function diffNumericTerms(
  before: Readonly<Record<string, number>>,
  after: Readonly<Record<string, number>>,
  epsilon = 1e-9,
): readonly TermDelta[] {
  const keys = Array.from(
    new Set([...Object.keys(before), ...Object.keys(after)]),
  );
  const diffs: TermDelta[] = [];
  for (const key of keys) {
    const a = before[key];
    const b = after[key];
    if (a === undefined || b === undefined || Math.abs(a - b) > epsilon) {
      diffs.push({ key, before: a, after: b });
    }
  }
  return diffs;
}

export function firstChangedTerm(
  before: Readonly<Record<string, number>>,
  after: Readonly<Record<string, number>>,
  epsilon = 1e-9,
): TermDelta | undefined {
  return diffNumericTerms(before, after, epsilon)[0];
}
