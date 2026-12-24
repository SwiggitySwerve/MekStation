import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { mapAerospaceDefinitionToState } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import { buildDuplicateAerospaceState } from '@/stores/aerospaceStoreRegistry';
import { createAerospaceStore } from '@/stores/useAerospaceStore';
import { createVehicleStore } from '@/stores/useVehicleStore';
import {
  clearAllVehicleStores,
  duplicateVehicle,
  registerVehicleStore,
} from '@/stores/vehicleStoreRegistry';
import { UnitContract } from '@/types/contracts';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { Era, getEraForYear } from '@/types/temporal/Era';
import {
  pickPersistedAerospaceState,
  pickPersistedVehicleState,
} from '@/unit-editor/unitDraftPersistence';
import { getEditorLibraryFingerprint } from '@/unit-editor/unitSaveStateAdapters';

import { getLibrarySaveEditor } from '../MultiUnitTabsUnitState';
import { serializeCustomLibraryState } from '../unitLibrarySave';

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

afterEach(() => clearAllVehicleStores());

const load = (file: string) =>
  UnitContract.parse(
    JSON.parse(readFileSync(join('public/data/units', file), 'utf8')),
  );

function aircraft() {
  const data = load('aerospace/Aeshna Heavy Drone Fighter.json');
  if (!isDefinitionForFamily('aerospace', data)) throw Error('Wrong family');
  return mapAerospaceDefinitionToState(data);
}

function hovercraft() {
  return mapToVehicleState(
    load('vehicles/Boreas Cavalry Hovercraft (Prime).json'),
  );
}

type EditorState = Parameters<typeof serializeCustomLibraryState>[0];

function expectWritten(state: EditorState, era: string, rulesLevel: string) {
  const saved = serializeCustomLibraryState(state);
  const metadata = { era, year: state.year, rulesLevel };
  expect(saved).toMatchObject(metadata);
  expect(saved).not.toHaveProperty('sourcePublication');
  const receipt = JSON.parse(
    getEditorLibraryFingerprint(getLibrarySaveEditor(state)),
  );
  expect(receipt).toMatchObject(metadata);
  return UnitContract.parse(JSON.parse(JSON.stringify(saved)));
}

it('retains a catalog era through a real save, contract reopen and year edits', () => {
  const editor = createAerospaceStore(aircraft());
  const state = editor.getState();
  expect(getEraForYear(state.year)).toBe(Era.JIHAD);
  const saved = expectWritten(state, 'CIVIL_WAR', 'EXPERIMENTAL');
  if (!isDefinitionForFamily('aerospace', saved)) throw Error('Wrong family');
  expectWritten(
    createAerospaceStore(mapAerospaceDefinitionToState(saved)).getState(),
    'CIVIL_WAR',
    'EXPERIMENTAL',
  );
  state.setYear(3151);
  expectWritten(editor.getState(), Era.IL_CLAN, 'EXPERIMENTAL');
  state.setYear(3072);
  expectWritten(editor.getState(), 'CIVIL_WAR', 'EXPERIMENTAL');
});

it('keeps the source rules tag and era independently until their own fields change', () => {
  const editor = createVehicleStore(hovercraft());
  const state = editor.getState();
  const saved = expectWritten(state, 'SUCCESSION_WARS', 'UNOFFICIAL');
  expectWritten(
    createVehicleStore(mapToVehicleState(saved)).getState(),
    'SUCCESSION_WARS',
    'UNOFFICIAL',
  );
  state.setRulesLevel(RulesLevel.ADVANCED);
  expectWritten(editor.getState(), 'SUCCESSION_WARS', 'ADVANCED');
  state.setYear(3151);
  expectWritten(editor.getState(), Era.IL_CLAN, 'ADVANCED');
  state.setRulesLevel(state.rulesLevel);
  expectWritten(editor.getState(), Era.IL_CLAN, 'UNOFFICIAL');
});

it('keeps the loaded labels in duplicates and in persisted drafts', () => {
  const a = aircraft();
  const v = hovercraft();
  const aDraft = JSON.parse(JSON.stringify(pickPersistedAerospaceState(a)));
  const vDraft = JSON.parse(JSON.stringify(pickPersistedVehicleState(v)));
  expectWritten(
    createAerospaceStore(aDraft).getState(),
    'CIVIL_WAR',
    'EXPERIMENTAL',
  );
  expectWritten(
    createVehicleStore(vDraft).getState(),
    'SUCCESSION_WARS',
    'UNOFFICIAL',
  );
  expectWritten(
    createAerospaceStore(buildDuplicateAerospaceState(a)).getState(),
    'CIVIL_WAR',
    'EXPERIMENTAL',
  );
  registerVehicleStore(createVehicleStore(v));
  expectWritten(
    duplicateVehicle(v.id)!.getState(),
    'SUCCESSION_WARS',
    'UNOFFICIAL',
  );
});

it('keeps the combat role and source book in saves, duplicates and drafts', () => {
  const a = aircraft();
  const v = hovercraft();
  const ofAircraft = { role: 'Attack Fighter', source: 'JHS:Terra' };
  const ofHovercraft = { role: 'None', source: 'AToW Companion' };
  for (const state of [
    createAerospaceStore(a).getState(),
    createAerospaceStore(
      JSON.parse(JSON.stringify(pickPersistedAerospaceState(a))),
    ).getState(),
    createAerospaceStore(buildDuplicateAerospaceState(a)).getState(),
  ])
    expect(serializeCustomLibraryState(state)).toMatchObject(ofAircraft);
  registerVehicleStore(createVehicleStore(v));
  for (const state of [
    createVehicleStore(
      JSON.parse(JSON.stringify(pickPersistedVehicleState(v))),
    ).getState(),
    duplicateVehicle(v.id)!.getState(),
  ])
    expect(serializeCustomLibraryState(state)).toMatchObject(ofHovercraft);
});

it('derives an era when the source has no era', () => {
  const data = load('vehicles/Boreas Cavalry Hovercraft (Prime).json');
  const state = createVehicleStore(
    mapToVehicleState({ ...data, era: undefined, rulesLevel: 'STANDARD' }),
  ).getState();
  expectWritten(state, getEraForYear(state.year), 'STANDARD');
});
