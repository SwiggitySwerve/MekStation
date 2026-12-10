import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { UnitState } from '@/stores/unitState';

import { mapCockpitType as convertCockpit } from '@/services/conversion/ValueMappings';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import {
  createLibrarySaveReceipt,
  getUnitDraftFingerprint,
  getUnitLibraryFingerprint,
} from '@/stores/unit/unitEditSnapshot';
import { stringifyUnitSaveFingerprint } from '@/stores/unitSaveFingerprints';
import { LIBRARY_WRITER_VERSION } from '@/stores/unitSaveState';
import { getEditorSaveState } from '@/stores/unitSaveStateAdapters';
import { getCockpitDefinition } from '@/types/construction/CockpitType';
import { Era } from '@/types/temporal/Era';
import { COCKPIT_COSTS } from '@/utils/construction/costCalculations';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

import lumberjack from '../../../../../public/data/units/battlemechs/1-age-of-war/standard/Lumberjack LM1-A.json';
import { mapCockpitType } from '../componentMappers';
import { parseUnit } from '../unitContractAdapter';
import { UnitLoaderService } from '../unitLoader';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));
beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

// MegaMek 48fcb2f64 Mek.java:3785-3793; TestMek.java:238-242;
// MekCostCalculator.java:66. Native identity, earliest date, mass and cost.
it.each([mapCockpitType, convertCockpit])(
  'preserves the Primitive Industrial definition',
  (map) => {
    const type = map('PRIMITIVE_INDUSTRIAL');
    expect(type).toBe('Primitive Industrial');
    expect(getCockpitDefinition(type)).toMatchObject({
      introductionYear: 2295,
      weight: 5,
      headSlots: 5,
      otherSlots: 0,
    });
    expect(COCKPIT_COSTS[type]).toBe(100000);
  },
);

it('retains Lumberjack cockpit identity through custom save and reload', () => {
  const loader = new UnitLoaderService();
  const state = loader.mapToUnitState(lumberjack, true);
  expect(state.cockpitType).toBe('Primitive Industrial');
  const saved = serializeCustomUnitState(state, {
    id: 'lumberjack-cockpit',
    chassis: 'Lumberjack',
    variant: 'LM1A',
    era: Era.AGE_OF_WAR,
  });
  expect(saved.cockpit).toBe('PRIMITIVE_INDUSTRIAL');
  expect(loader.mapToUnitState(parseUnit(saved), false).cockpitType).toBe(
    'Primitive Industrial',
  );
});

// MegaMek 48fcb2f64 Mek.java:1720-1734 (calculateWalk): a primitive cockpit's rating is
// divided by 1.2 and rounded up to five before dividing by tonnage.
it('saves the primitive-cockpit walk MP', () => {
  const loader = new UnitLoaderService();
  const state = loader.mapToUnitState(lumberjack, true);
  const identity = {
    id: 'lumberjack-walk',
    chassis: 'Lumberjack',
    variant: 'LM1A',
    era: Era.AGE_OF_WAR,
  };
  // Catalog: 220 / 1.2 = 183.3 -> 185 -> floor(185 / 60) = 3, as the source file says.
  expect(serializeCustomUnitState(state, identity).movement.walk).toBe(
    lumberjack.movement.walk,
  );
  // 300 / 1.2 = 250 -> floor(250 / 60) = 4, where rating / tonnage alone gives 5.
  expect(
    serializeCustomUnitState({ ...state, engineRating: 300 }, identity).movement
      .walk,
  ).toBe(4);
});

// unitSaveState.rules.md § Writer version bump policy: writer 4 writes the primitive-cockpit
// walk (Mek.java:1720-1734); writer 3 wrote rating / tonnage. Receipts from writer 3 on an
// unedited unit must read as saved-older-writer, not changed.
describe('library receipts from before the primitive-walk writer', () => {
  const opened = (): UnitState => ({
    ...new UnitLoaderService().mapToUnitState(lumberjack, true),
    engineRating: 300,
    isModified: false,
  });
  // The same library bytes with writer 3's walk; the editor draft is from an older model.
  const olderReceipt = (state: UnitState, writerVersion: number) => {
    const bytes = JSON.parse(getUnitLibraryFingerprint(state));
    bytes.movement.walk = Math.floor(state.engineRating / state.tonnage);
    return {
      id: 'pre-primitive-walk-library-copy',
      version: 2,
      fingerprint: stringifyUnitSaveFingerprint(bytes),
      draftFingerprint: 'older-editor-draft',
      writerVersion,
    };
  };
  const libraryState = (state: UnitState) =>
    getEditorSaveState({ store: 'battlemech', state }).library.state;

  it('moves only the saved walk for a primitive cockpit', () => {
    const state = opened();
    const current = JSON.parse(getUnitLibraryFingerprint(state));
    const older = JSON.parse(olderReceipt(state, 3).fingerprint);
    expect([older.movement.walk, current.movement.walk]).toEqual([5, 4]);
    expect({ ...older, movement: current.movement }).toEqual(current);
    expect(getUnitDraftFingerprint(state)).not.toBe('older-editor-draft');
  });

  it('reads a version-3 receipt on an unedited primitive unit as saved-older-writer', () => {
    expect(LIBRARY_WRITER_VERSION).toBeGreaterThan(3);
    const state = opened();
    expect(
      libraryState({ ...state, librarySave: olderReceipt(state, 3) }),
    ).toBe('saved-older-writer');
  });

  it('loads a writer-3 library file and re-saves it with writer 4, losing nothing', () => {
    const loader = new UnitLoaderService();
    const identity = {
      id: 'lumberjack-rating-300',
      chassis: 'Lumberjack',
      variant: 'LM1A',
      era: Era.AGE_OF_WAR,
    };
    // A stable custom-library file, then the bytes writer 3 wrote for it (walk = rating / tonnage).
    const custom = serializeCustomUnitState(
      loader.mapToUnitState(
        parseUnit(serializeCustomUnitState(opened(), identity)),
        false,
      ),
      identity,
    );
    expect(custom.movement.walk).toBe(4);
    const writer3 = { ...custom, movement: { ...custom.movement, walk: 5 } };

    const reopened = {
      ...loader.mapToUnitState(parseUnit(writer3), false),
      isModified: false,
    };
    expect(reopened.engineRating).toBe(300);
    expect(reopened.cockpitType).toBe('Primitive Industrial');
    const resaved = serializeCustomUnitState(reopened, identity);
    // Only the walk moves, to MegaMek's calculateWalk() value; every other field survives.
    expect(resaved.movement.walk).toBe(4);
    expect({ ...resaved, movement: writer3.movement }).toEqual(writer3);

    const receipt = createLibrarySaveReceipt(reopened, {
      id: identity.id,
      version: 2,
    });
    expect(receipt.writerVersion).toBe(LIBRARY_WRITER_VERSION);
    expect(libraryState({ ...reopened, librarySave: receipt })).toBe('matched');
  });

  it('reads the same bytes from the current writer as changed', () => {
    const state = opened();
    expect(
      libraryState({
        ...state,
        librarySave: olderReceipt(state, LIBRARY_WRITER_VERSION),
      }),
    ).toBe('changed');
  });
});
