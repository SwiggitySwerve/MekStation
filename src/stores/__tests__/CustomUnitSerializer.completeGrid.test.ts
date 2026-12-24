import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IRawSerializedUnit } from '@/services/units/unitLoaderService/types';
import type { UnitState } from '@/unit-editor/unitState';

import {
  getMTFCriticalSlotSystemIdentity,
  getMTFCriticalSlotSystemToken,
} from '@/services/conversion/MTFVocabulary';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import {
  parseUnit,
  UnitLoaderService,
} from '@/services/units/unitLoaderService';
import { getCriticalSlotsForLocation } from '@/services/units/unitLoaderService/criticalSlotEquipment';
import { parseCriticalSlotToken } from '@/services/units/unitLoaderService/equipmentResolution';
import { createUnitStore } from '@/stores/useUnitStore';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { GyroType } from '@/types/construction/GyroType';
import { getLocationsForConfig } from '@/types/construction/MechConfigurationSystem';
import { Era } from '@/types/temporal/Era';
import {
  getUnitDraftFingerprint,
  getUnitLibraryFingerprint,
} from '@/unit-editor/unitEditSnapshot';
import { normalizeUnitSaveEquipmentIds } from '@/unit-editor/unitSaveFingerprints';
import { LIBRARY_WRITER_VERSION } from '@/unit-editor/unitSaveState';
import { getEditorSaveState } from '@/unit-editor/unitSaveStateAdapters';
import { getSlotParts } from '@/utils/construction/slotOperations/parts';
import { getFixedSlotNames } from '@/utils/construction/slotOperations/topology';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';
import { getFixedSlotIdentity } from '@/utils/serialization/CustomUnitSerializer.sourceCells';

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

// Biped, quad (XL gyro, small cockpit), armored torso-mounted cockpit, command
// console, tripod, QuadVee, LAM, small-cockpit LAM (Avionics at HD:3, Sensors
// at HD:4) and an armored-gyro Omni.
const CATALOG = [
  '2-star-league/standard/Atlas AS7-D.json',
  '6-dark-age/standard/Celerity CLR-03-OB.json',
  '5-civil-war/standard/Great Turtle GTR-2.json',
  '2-star-league/advanced/BattleMaster BLR-1Gc.json',
  "6-dark-age/standard/'Battle Tripod' R-H3L-2X.json",
  '6-dark-age/experimental/Boreas Prime.json',
  '2-star-league/standard/Shadow Hawk LAM SHD-X1.json',
  '5-civil-war/standard/Pwwka S-PW-1LAM.json',
  '6-dark-age/experimental/Mad Cat Mk IV A.json',
];
const ATLAS = CATALOG[0];
const MINIMAL_SAVE =
  'src/components/customizer/tabs/__tests__/fixtures/old-main-ammo-identity/sentinel-stn-3l.saved';

function source(path: string): IRawSerializedUnit {
  return parseUnit(
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/units/battlemechs', path),
        'utf8',
      ),
    ),
  );
}

const load = (path: string) =>
  new UnitLoaderService().mapToUnitState(source(path), true);

function save(state: UnitState) {
  return JSON.parse(
    JSON.stringify(
      serializeCustomUnitState(state, {
        id: 'custom-complete-grid-test',
        chassis: state.chassis,
        variant: state.model,
        era: Era.DARK_AGE,
      }),
    ),
  ) as IRawSerializedUnit;
}

const reopen = (document: unknown): UnitState =>
  new UnitLoaderService().mapToUnitState(
    parseUnit(JSON.parse(JSON.stringify(document))),
    false,
  );

const cells = (
  document: Pick<IRawSerializedUnit, 'criticalSlots'>,
  location: MechLocation,
) => getCriticalSlotsForLocation(document.criticalSlots, location) ?? [];

const fixedSlots = (state: UnitState, location: MechLocation) =>
  getFixedSlotNames(
    location,
    state.engineType,
    state.engineRating,
    state.gyroType,
    state.armActuators,
    state.cockpitType,
    state.configuration,
  );

const identity = (token: string | null | undefined) =>
  token
    ? getMTFCriticalSlotSystemIdentity(
        parseCriticalSlotToken(token).lookupToken,
      )
    : undefined;

const mounts = (state: UnitState) =>
  state.equipment.map(({ equipmentId, location, slots }) => ({
    equipmentId,
    location,
    slots,
  }));

/** Every cell topology owns, for the current selections, as written. */
function fixedCells(state: UnitState, document: IRawSerializedUnit) {
  return getLocationsForConfig(state.configuration).flatMap((location) =>
    [...fixedSlots(state, location).keys()].map(
      (index) => `${location}:${index}:${cells(document, location)[index]}`,
    ),
  );
}

describe('MTFVocabulary canonical fixed-system tokens', () => {
  it.each([
    ['life support', 'Life Support'],
    ['sensors', 'Sensors'],
    ['cockpit', 'Cockpit'],
    ['gyro', 'Gyro'],
    ['shoulder', 'Shoulder'],
    ['upper arm', 'Upper Arm Actuator'],
    ['lower arm', 'Lower Arm Actuator'],
    ['hand', 'Hand Actuator'],
    ['hip', 'Hip'],
    ['upper leg', 'Upper Leg Actuator'],
    ['lower leg', 'Lower Leg Actuator'],
    ['foot', 'Foot Actuator'],
  ])('spells %s as the native writer does: %s', (name, token) => {
    expect(getMTFCriticalSlotSystemToken(name)).toBe(token);
    expect(getMTFCriticalSlotSystemIdentity(token)).toBe(name);
  });
});

describe('complete fixed grid on source-backed saves', () => {
  it.each(CATALOG)(
    'an untouched %s saves and reopens every topology cell verbatim',
    (path) => {
      const state = load(path);
      const native = source(path);
      const document = save(state);
      const expected = fixedCells(state, native);
      expect(fixedCells(state, document)).toEqual(expected);
      const reopened = reopen(document);
      if (!reopened.bvContext) throw new Error('Reopen must keep its source');
      expect(fixedCells(reopened, reopened.bvContext.source)).toEqual(expected);
      expect(mounts(reopened)).toEqual(mounts(state));
    },
  );

  it.each(CATALOG)('a second save of %s writes an identical grid', (path) => {
    const first = save(load(path));
    const second = save(reopen(first));
    expect(second.criticalSlots).toEqual(first.criticalSlots);
  });

  it('writes the current topology after a system edit, spelled by MTFVocabulary, and resaves it identically', () => {
    const first = save({ ...load(ATLAS), gyroType: GyroType.COMPACT });
    expect(cells(first, MechLocation.CENTER_TORSO).slice(3, 5)).toEqual([
      'Gyro',
      'Gyro',
    ]);
    expect(cells(first, MechLocation.LEFT_ARM).slice(0, 4)).toEqual([
      'Shoulder',
      'Upper Arm Actuator',
      'Lower Arm Actuator',
      'Hand Actuator',
    ]);
    // HD:3 holds the Atlas's mounted heat sink; topology owns the rest.
    const head = cells(first, MechLocation.HEAD);
    expect([head[0], head[1], head[2], head[4], head[5]]).toEqual([
      'Life Support',
      'Sensors',
      'Cockpit',
      'Sensors',
      'Life Support',
    ]);
    expect(save(reopen(first)).criticalSlots).toEqual(first.criticalSlots);
  });
});

describe('minimal-format saves', () => {
  const minimal = () =>
    parseUnit(
      JSON.parse(readFileSync(join(process.cwd(), MINIMAL_SAVE), 'utf8')),
    );

  it('opens exactly as today and becomes complete on the next save', () => {
    const document = minimal();
    const opened = reopen(document);
    // No synthesis on load: the opened source is the stored grid as written.
    expect(opened.bvContext?.source.criticalSlots).toEqual(
      document.criticalSlots,
    );
    const resaved = save(opened);
    for (const location of getLocationsForConfig(opened.configuration)) {
      for (const [index, name] of fixedSlots(opened, location)) {
        const expected = getFixedSlotIdentity(name, opened.gyroType);
        if (expected === 'engine') continue;
        expect([
          location,
          index,
          identity(cells(resaved, location)[index]),
        ]).toEqual([location, index, expected]);
      }
    }
    // Both arm spellings read as the same actuators and never as mounts.
    expect(mounts(reopen(resaved))).toEqual(mounts(opened));
    expect(reopen(resaved).armActuators).toEqual(opened.armActuators);
    expect(save(reopen(resaved)).criticalSlots).toEqual(resaved.criticalSlots);
  });
});

describe('fixed cells on reopen', () => {
  it('resolves complete-grid fixed cells as systems, never as mounts or notices', () => {
    const state = load(ATLAS);
    const reopened = reopen(save(state));
    expect(mounts(reopened)).toEqual(mounts(state));
    const fixed = new Set(
      getLocationsForConfig(reopened.configuration).flatMap((location) =>
        [...fixedSlots(reopened, location).keys()].map(
          (index) => `${location}:${index}`,
        ),
      ),
    );
    expect(
      (reopened.unrecoveredCriticalSlots ?? []).filter((entry) =>
        fixed.has(`${entry.location}:${entry.slot}`),
      ),
    ).toEqual([]);
  });

  it('never turns an unknown long name at a fixed index into a phantom mount', () => {
    const state = load(ATLAS);
    const document = save(state);
    const arm = [...cells(document, MechLocation.LEFT_ARM)];
    arm[1] = 'Upper Arm Actuator Assembly';
    const altered = {
      ...document,
      criticalSlots: {
        ...document.criticalSlots,
        [MechLocation.LEFT_ARM]: arm,
      },
    };
    const reopened = reopen(altered);
    expect(
      reopened.equipment.filter((item) =>
        getSlotParts(item).some(
          (part) =>
            part.location === MechLocation.LEFT_ARM && part.slots.includes(1),
        ),
      ),
    ).toEqual([]);
    expect(mounts(reopened)).toEqual(mounts(state));
    // The unknown spelling is not the topology identity, so it is not kept.
    expect(cells(save(reopened), MechLocation.LEFT_ARM)[1]).toBe(
      'Upper Arm Actuator',
    );
  });
});

describe('library fingerprint cells', () => {
  // getUnitLibraryFingerprint renames every live instanceId, so the source
  // mount must be found by what it is and where it sits, as the BV projection
  // finds it.
  it.each([
    ['5-civil-war/standard/Beowulf BEO-X-7a.json', ' (ARMORED)'],
    ['5-civil-war/standard/Great Turtle GTR-2.json', ' (ARMORED)'],
    [ATLAS, ' (R)'],
  ])(
    'renamed instance ids keep the real save cells of %s,%s included',
    (path, marker) => {
      const state = load(path);
      const real = save(state).criticalSlots;
      expect(
        Object.values(real ?? {})
          .flat()
          .filter((cell) => cell?.endsWith(marker)).length,
      ).toBeGreaterThan(0);
      const renamed = save({
        ...state,
        equipment: normalizeUnitSaveEquipmentIds(state.equipment),
      }).criticalSlots;
      expect(renamed).toEqual(real);
    },
  );
});

describe('library receipts from before the complete-grid writer', () => {
  const libraryState = (state: UnitState) =>
    getEditorSaveState({ store: 'battlemech', state }).library.state;
  // Receipt bytes from a writer that wrote no head, torso or leg fixed cells:
  // the same state written without source context.
  const olderReceipt = (state: UnitState) => ({
    id: 'pre-complete-grid-library-copy',
    version: 4,
    fingerprint: getUnitLibraryFingerprint({ ...state, bvContext: undefined }),
    draftFingerprint: getUnitDraftFingerprint(state),
    writerVersion: 2,
  });

  it('reads a version-2 receipt on a freshly opened unit as saved-older-writer', () => {
    const state = { ...reopen(save(load(ATLAS))), isModified: false };
    const receipt = olderReceipt(state);
    expect(receipt.writerVersion).toBeLessThan(LIBRARY_WRITER_VERSION);
    expect(getUnitLibraryFingerprint(state)).not.toBe(receipt.fingerprint);
    expect(libraryState({ ...state, librarySave: receipt })).toBe(
      'saved-older-writer',
    );
  });

  it('reads a version-2 receipt after a real edit as changed', () => {
    const store = createUnitStore(reopen(save(load(ATLAS))));
    store.setState({ librarySave: olderReceipt(store.getState()) });
    store.getState().setHeatSinkCount(store.getState().heatSinkCount + 1);
    expect(store.getState().isModified).toBe(true);
    expect(libraryState(store.getState())).toBe('changed');
  });
});
