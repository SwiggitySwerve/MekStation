/** Store/serializer adapters for the plain save-state owner; no construction decisions. */
import type { FamilyEditorState } from '@/services/units/unitLoaderService/types';

import { legacyProtoChassisLabel } from '@/utils/construction/protomech/legacyUltraheavy';
import {
  getSaveEra,
  serializeCustomAerospaceState,
  serializeCustomSmallUnitState,
  serializeCustomVehicleState,
} from '@/utils/serialization/CustomUnitSerializer';

import type { ILibrarySaveReceipt, SaveState } from './unitSaveState';
import type { UnitState } from './unitState';

import {
  getUnitDraftFingerprint,
  getUnitLibraryFingerprint,
} from './unit/unitEditSnapshot';
import {
  pickPersistedAerospaceState,
  pickPersistedBattleArmorState,
  pickPersistedInfantryState,
  pickPersistedProtoMechState,
  pickPersistedVehicleState,
} from './unitDraftPersistence';
import {
  normalizeUnitSaveEquipmentIds,
  stringifyUnitSaveFingerprint,
} from './unitSaveFingerprints';
import {
  createUnitLibrarySaveReceipt,
  getUnitLibrarySavePatch,
  getUnitSaveState,
} from './unitSaveState';

export type UnitSaveEditor =
  | { readonly store: 'battlemech'; readonly state: UnitState }
  | Exclude<FamilyEditorState, { store: 'capital' }>;

type NonMechEditor = Exclude<UnitSaveEditor, { store: 'battlemech' }>;

/** Adapt non-mech mount IDs to the existing ID/link normalization contract. */
function normalizedMounts<
  T extends { readonly id: string; readonly linkedAmmoId?: string },
>(mounts: readonly T[]) {
  return normalizeUnitSaveEquipmentIds(
    mounts.map((mount) => ({ ...mount, instanceId: mount.id })),
  ).map(({ instanceId, ...mount }) => ({ ...mount, id: instanceId }));
}

function normalizedEditor(editor: NonMechEditor): NonMechEditor {
  switch (editor.store) {
    case 'infantry':
      return editor;
    case 'vehicle':
      return {
        ...editor,
        state: {
          ...editor.state,
          equipment: normalizedMounts(editor.state.equipment),
        },
      };
    case 'aerospace':
      return {
        ...editor,
        state: {
          ...editor.state,
          equipment: normalizedMounts(editor.state.equipment),
        },
      };
    case 'battlearmor':
      return {
        ...editor,
        state: {
          ...editor.state,
          equipment: normalizedMounts(editor.state.equipment),
        },
      };
    case 'protomech':
      return {
        ...editor,
        state: {
          ...editor.state,
          // Reviewed loader shim (unitSaveState.rules.md): a biped above 9 t keeps the
          // `Ultraheavy` label it was fingerprinted with before 4.1-b3d, so stored
          // draft and library fingerprints still match. Quads and gliders were never relabelled.
          chassisType: legacyProtoChassisLabel(
            editor.state.chassisType,
            editor.state.tonnage,
          ),
          equipment: normalizedMounts(editor.state.equipment),
        },
      };
    default:
      return unreachableEditor(editor);
  }
}

function unreachableEditor(editor: never): never {
  throw new Error(`Unhandled unit save editor: ${String(editor)}`);
}

function persistedProjection(editor: NonMechEditor) {
  switch (editor.store) {
    case 'vehicle':
      return pickPersistedVehicleState(editor.state);
    case 'aerospace':
      return pickPersistedAerospaceState(editor.state);
    case 'infantry':
      return pickPersistedInfantryState(editor.state);
    case 'battlearmor':
      return pickPersistedBattleArmorState(editor.state);
    case 'protomech':
      return pickPersistedProtoMechState(editor.state);
    default:
      return unreachableEditor(editor);
  }
}

const DRAFT_METADATA = new Set([
  'id',
  'createdAt',
  'lastModifiedAt',
  'isModified',
  'librarySave',
  'bvBreakdown',
]);

/**
 * STEP-4-ACCEPTANCE F1 (crew half, 3.2-vd 4a-1): vehicle crew is derived from
 * the design, so neither vehicle save fingerprint compares it (draft root
 * `crewSize`, library `vehicleEditor.crewSize`). The weight class is derived
 * too (3.2.7) and never read back, so `vehicleEditor.weightClass`, present,
 * absent or stale, never marks a save as older (lead's A5 call). Every other
 * key still counts.
 */
const VEHICLE_DRAFT_CREW_KEY = 'crewSize';
const VEHICLE_EDITOR_DERIVED = { crewSize: undefined, weightClass: undefined };

/**
 * A stored vehicle receipt keeps its literal bytes; comparison reads it without
 * its crew. An unparseable receipt is compared as stored, so it stays changed.
 */
function withoutVehicleCrew(fingerprint: string, library: boolean): string {
  let value: unknown;
  try {
    value = JSON.parse(fingerprint);
  } catch {
    return fingerprint;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return fingerprint;
  const record = value as Record<string, unknown>;
  if (!library)
    return stringifyUnitSaveFingerprint({
      ...record,
      [VEHICLE_DRAFT_CREW_KEY]: undefined,
    });
  const editor = record.vehicleEditor;
  return editor && typeof editor === 'object' && !Array.isArray(editor)
    ? stringifyUnitSaveFingerprint({
        ...record,
        vehicleEditor: { ...editor, ...VEHICLE_EDITOR_DERIVED },
      })
    : fingerprint;
}

function comparableReceipt(
  editor: UnitSaveEditor,
  receipt: ILibrarySaveReceipt,
): ILibrarySaveReceipt {
  if (editor.store !== 'vehicle') return receipt;
  return {
    ...receipt,
    fingerprint: withoutVehicleCrew(receipt.fingerprint, true),
    ...(receipt.draftFingerprint === undefined
      ? {}
      : {
          draftFingerprint: withoutVehicleCrew(receipt.draftFingerprint, false),
        }),
  };
}

/** Field joins belong in the persisted projection; undefined stays absent in canonical JSON. */
export function getEditorDraftFingerprint(editor: UnitSaveEditor): string {
  if (editor.store === 'battlemech')
    return getUnitDraftFingerprint(editor.state);
  const projection = persistedProjection(normalizedEditor(editor));
  return stringifyUnitSaveFingerprint(
    Object.fromEntries(
      Object.entries(projection).filter(
        ([key]) =>
          !DRAFT_METADATA.has(key) &&
          !(editor.store === 'vehicle' && key === VEHICLE_DRAFT_CREW_KEY),
      ),
    ),
  );
}

export function getEditorLibraryFingerprint(editor: UnitSaveEditor): string {
  if (editor.store === 'battlemech')
    return getUnitLibraryFingerprint(editor.state);
  const normalized = normalizedEditor(editor);
  const state = normalized.state;
  const identity = {
    // Non-mech serializers validate a transport ID before fingerprinting.
    id: 'unit-save-fingerprint',
    chassis: state.chassis,
    variant: state.model,
    // The save's era owner: non-mech editors keep no loaded baselines.
    era: getSaveEra(state.year, undefined),
  };
  const data =
    normalized.store === 'vehicle'
      ? serializeCustomVehicleState(normalized.state, identity)
      : normalized.store === 'aerospace'
        ? serializeCustomAerospaceState(normalized.state, identity)
        : serializeCustomSmallUnitState(
            normalized.state,
            identity,
            'fingerprint',
          );
  return stringifyUnitSaveFingerprint({
    ...data,
    id: '',
    sourceDefinition: undefined,
    ...('vehicleEditor' in data && data.vehicleEditor
      ? { vehicleEditor: { ...data.vehicleEditor, ...VEHICLE_EDITOR_DERIVED } }
      : {}),
  });
}

export function createEditorLibrarySaveReceipt(
  editor: UnitSaveEditor,
  reference: Pick<ILibrarySaveReceipt, 'id' | 'version'>,
): ILibrarySaveReceipt {
  return createUnitLibrarySaveReceipt(reference, {
    draft: getEditorDraftFingerprint(editor),
    library: getEditorLibraryFingerprint(editor),
  });
}

/** Compare today's draft to the submitted receipt, including completions after later edits. */
export function getEditorLibrarySavePatch(
  current: UnitSaveEditor,
  receipt: ILibrarySaveReceipt,
): ReturnType<typeof getUnitLibrarySavePatch> {
  return getUnitLibrarySavePatch(
    comparableReceipt(current, receipt),
    getEditorDraftFingerprint(current),
  );
}

export function getEditorSaveState(
  editor: UnitSaveEditor,
  draft: SaveState['draft'] = 'pending',
): SaveState {
  const receipt = editor.state.librarySave;
  return getUnitSaveState(
    receipt
      ? { ...editor.state, librarySave: comparableReceipt(editor, receipt) }
      : editor.state,
    editor.state.librarySave ? getEditorLibraryFingerprint(editor) : '',
    editor.state.librarySave ? getEditorDraftFingerprint(editor) : undefined,
    draft,
  );
}
