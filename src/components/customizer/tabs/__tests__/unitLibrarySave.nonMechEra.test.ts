/**
 * Both the library writer and its fingerprint use the editor's loaded
 * publication when choosing the era.
 */
import {
  clearNonMechSaveCases,
  nonMechSaveCases,
} from '@/stores/__tests__/nonMechSaveState.test-support';
import { Era } from '@/types/temporal/Era';
import { getEditorLibraryFingerprint } from '@/unit-editor/unitSaveStateAdapters';
import { getEditorSaveEra } from '@/utils/serialization/CustomUnitSerializer';

import { getLibrarySaveEditor } from '../MultiUnitTabsUnitState';
import { serializeCustomLibraryState } from '../unitLibrarySave';

jest.mock('@/utils/serialization/CustomUnitSerializer', () => {
  const actual = jest.requireActual(
    '@/utils/serialization/CustomUnitSerializer',
  );
  return { ...actual, getEditorSaveEra: jest.fn(actual.getEditorSaveEra) };
});

const ownerRule = jest.requireActual(
  '@/utils/serialization/CustomUnitSerializer',
).getEditorSaveEra;

afterEach(() => {
  jest.mocked(getEditorSaveEra).mockImplementation(ownerRule);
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

  it('uses the same editor era for the save and the receipt', () => {
    jest.mocked(getEditorSaveEra).mockImplementation(() => Era.JIHAD);
    expect(eras(create, 2850)).toEqual({
      saved: Era.JIHAD,
      fingerprint: Era.JIHAD,
    });
  });
});
