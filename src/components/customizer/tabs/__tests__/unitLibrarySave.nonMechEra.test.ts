/**
 * Row 2.2.35: non-mech library fingerprints take their era from the save's era
 * owner (getSaveEra), so a receipt fingerprints the era the save writes.
 */
import {
  clearNonMechSaveCases,
  nonMechSaveCases,
} from '@/stores/__tests__/nonMechSaveState.test-support';
import { getEditorLibraryFingerprint } from '@/stores/unitSaveStateAdapters';
import { Era } from '@/types/temporal/Era';
import { getSaveEra } from '@/utils/serialization/CustomUnitSerializer';

import { getLibrarySaveEditor } from '../MultiUnitTabsUnitState';
import { serializeCustomLibraryState } from '../unitLibrarySave';

jest.mock('@/utils/serialization/CustomUnitSerializer', () => {
  const actual = jest.requireActual(
    '@/utils/serialization/CustomUnitSerializer',
  );
  return { ...actual, getSaveEra: jest.fn(actual.getSaveEra) };
});

const ownerRule = jest.requireActual(
  '@/utils/serialization/CustomUnitSerializer',
).getSaveEra;

afterEach(() => {
  jest.mocked(getSaveEra).mockImplementation(ownerRule);
  clearNonMechSaveCases();
});

function eras(create: () => { getState: () => object }, year: number) {
  const state = { ...create().getState(), year } as Parameters<
    typeof serializeCustomLibraryState
  >[0];
  const saved = serializeCustomLibraryState(state) as { era: string };
  const fingerprint = JSON.parse(
    getEditorLibraryFingerprint(getLibrarySaveEditor(state)),
  ) as { era: string };
  return { saved: saved.era, fingerprint: fingerprint.era };
}

describe.each(nonMechSaveCases)('$family library fingerprint', ({ create }) => {
  it.each([
    [2850, Era.EARLY_SUCCESSION_WARS],
    [3060, Era.CLAN_INVASION],
  ])('fingerprints the era the save writes for year %p', (year, era) => {
    expect(eras(create, year)).toEqual({ saved: era, fingerprint: era });
  });

  it('follows the save era owner, not a copy of its rule', () => {
    jest.mocked(getSaveEra).mockImplementation(() => Era.JIHAD);
    expect(eras(create, 2850)).toEqual({
      saved: Era.JIHAD,
      fingerprint: Era.JIHAD,
    });
  });
});
