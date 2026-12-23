import { render, screen } from '@testing-library/react';
import path from 'node:path';

import { ForceStatsCompleteness } from '@/components/force/ForceStatsCompleteness';
import { calculateStats } from '@/services/forces/ForceRepository.helpers';
import { resolveNodeCanonicalUnitStats } from '@/services/forces/ForceRepository.helpers.server';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { index } from '@/services/units/__tests__/battleMechRegeneration.test-helpers';
import removedIds from '@/services/units/__tests__/fixtures/battleMechRemovedIds.json';
import { ForcePosition } from '@/types/force';

afterEach(() => {
  resetSQLiteService();
});

it('shows all 36 removed references while retaining the valid-unit subtotal', () => {
  getSQLiteService({ path: ':memory:' }).initialize();
  expect(removedIds).toHaveLength(36);
  for (const id of removedIds) {
    expect(index.units.some((row) => row.id === id)).toBe(false);
    expect(resolveNodeCanonicalUnitStats(`battlemechs:${id}`)).toEqual({
      missingUnit: { family: 'battlemechs', id },
    });
  }
  const stats = calculateStats(
    ['atlas-as7-d', ...removedIds].map((unitId, slot) => ({
      id: String(slot),
      unitId,
      pilotId: null,
      slot,
      position: ForcePosition.Member,
    })),
    { canonicalUnitStatsResolver: resolveNodeCanonicalUnitStats },
  );
  const atlas = resolveNodeCanonicalUnitStats('atlas-as7-d');
  if (!atlas || 'missingUnit' in atlas)
    throw new Error('Missing Atlas control');
  expect(stats).toMatchObject({
    complete: false,
    totalBV: atlas.bv,
    totalTonnage: atlas.tonnage,
  });
  expect(stats.missingUnits).toHaveLength(36);
  render(<ForceStatsCompleteness stats={stats} />);
  expect(screen.getByText('Incomplete Totals')).toBeInTheDocument();
  for (const id of removedIds)
    expect(
      screen.getByText(`Unit not found: (battlemechs, ${id})`),
    ).toBeInTheDocument();
});
