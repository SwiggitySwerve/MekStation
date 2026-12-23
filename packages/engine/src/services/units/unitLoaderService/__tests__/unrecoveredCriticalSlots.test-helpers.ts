import type { IUnrecoveredCriticalSlot } from '@/types/unit/UnitLoadDiagnostics';
import type { UnitState } from '@/unit-editor/unitState';

import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { Era } from '@/types/temporal/Era';
import {
  getUnitDraftFingerprint,
  getUnitLibraryFingerprint,
} from '@/unit-editor/unitEditSnapshot';
import { getEditorSaveState } from '@/unit-editor/unitSaveStateAdapters';
import {
  SOURCE_ONLY_FACTS,
  serializeCustomUnitState,
} from '@/utils/serialization/CustomUnitSerializer';

import scarecrow from '../../../../../../../public/data/units/battlemechs/6-dark-age/standard/Scarecrow UCU-F4.json';
import { parseUnit } from '../unitContractAdapter';
import { UnitLoaderService } from '../unitLoader';

export const loader = new UnitLoaderService();

export function expectedCells(
  text: string,
  location: MechLocation,
  ...slots: number[]
): IUnrecoveredCriticalSlot[] {
  return slots.map((slot) => ({ text, location, slot }));
}
export const L = MechLocation;
export const SCARECROW_LOSS = [
  ...expectedCells('IS Endo-Composite', L.LEFT_ARM, 9, 10),
  ...expectedCells('Chameleon Light Polarization Shield', L.LEFT_ARM, 11),
  ...expectedCells('IS Endo-Composite', L.RIGHT_ARM, 9, 10),
  ...expectedCells('Chameleon Light Polarization Shield', L.RIGHT_ARM, 11),
  ...expectedCells('Jump Jet', L.LEFT_TORSO, 6),
  ...expectedCells('IS Endo-Composite', L.LEFT_TORSO, 10),
  ...expectedCells('Chameleon Light Polarization Shield', L.LEFT_TORSO, 11),
  ...expectedCells('Jump Jet', L.RIGHT_TORSO, 6),
  ...expectedCells('IS Endo-Composite', L.RIGHT_TORSO, 9, 10),
  ...expectedCells('Chameleon Light Polarization Shield', L.RIGHT_TORSO, 11),
  ...expectedCells('Jump Jet', L.CENTER_TORSO, 8),
  ...expectedCells('Chameleon Light Polarization Shield', L.LEFT_LEG, 5),
  ...expectedCells('Chameleon Light Polarization Shield', L.RIGHT_LEG, 5),
];
export const UNI_LOSS = [
  ...expectedCells('ISThumper', L.LEFT_TORSO, 0, 1, 2, 3, 4, 5, 6),
  ...expectedCells('Cargo:SIZE:1.0', L.LEFT_TORSO, 7, 8, 9),
  ...expectedCells('ISThumper', L.RIGHT_TORSO, 0, 1, 2, 3, 4, 5, 6),
  ...expectedCells('Cargo:SIZE:1.0', L.RIGHT_TORSO, 8, 9, 10),
  ...expectedCells('ISThumper', L.CENTER_TORSO, 10),
];
export const save = (state: UnitState) =>
  serializeCustomUnitState(state, {
    id: 'saved-probe',
    chassis: state.chassis,
    variant: state.model,
    era: Era.LATE_SUCCESSION_WARS,
  });

/** The pre-S1 writer: the same unit without the source facts S1 keeps. */
function withoutSourceOnlyFacts(state: UnitState): UnitState {
  const source = state.bvContext?.source;
  if (!source) throw new Error('Expected a loaded source');
  return {
    ...state,
    bvContext: {
      ...state.bvContext,
      source: Object.fromEntries(
        Object.entries(source).filter(
          ([key]) => !(SOURCE_ONLY_FACTS as readonly string[]).includes(key),
        ),
      ) as typeof source,
    },
  };
}

export const opened = () => loader.mapToUnitState(parseUnit(scarecrow), false);
export const libraryState = (state: UnitState) =>
  getEditorSaveState({ store: 'battlemech', state }).library.state;
/** A receipt the pre-S1 writer made: no writerVersion, no source facts. */
export const legacyReceipt = (
  state: UnitState,
  draftFingerprint = getUnitDraftFingerprint(state),
) => ({
  id: 'pre-s1-library-copy',
  version: 4,
  fingerprint: getUnitLibraryFingerprint(withoutSourceOnlyFacts(state)),
  draftFingerprint,
});
export const olderReceipt = (state: UnitState, writerVersion?: number) => {
  const before = withoutPrD1Mounts(state);
  return {
    id: 'pre-pr-d1-library-copy',
    version: 6,
    fingerprint: getUnitLibraryFingerprint(before),
    draftFingerprint: getUnitDraftFingerprint(before),
    ...(writerVersion === undefined ? {} : { writerVersion }),
  };
};

/** What the version-1 writer saved for Scarecrow: no crit-only Bloodhound or IS CASE II mount. */
function withoutPrD1Mounts(state: UnitState): UnitState {
  return {
    ...state,
    equipment: state.equipment.filter(
      (item) =>
        !['bloodhound-active-probe', 'caseii'].includes(item.equipmentId),
    ),
  };
}
