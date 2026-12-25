/**
 * Saved-design downloads: writes a library design as the MegaMek file its
 * family uses (MTF for BattleMechs, BLK for vehicles, aerospace, battle armor,
 * infantry and ProtoMechs), then imports the file through the same importer
 * the library uses before offering it.
 *
 * The file is written only from the saved revision the page shows: the load
 * must answer for the same design and revision, or the download stops and
 * asks for a reload.
 *
 * The result never claims a lossless file. It reports what was checked
 * (`checked`): the file imports as the same chassis, model, type and tonnage;
 * mounts retain item and location, MTF slots, and any Battle Armor trooper
 * and anti-personnel assignments. Other saved construction settings read back
 * the same; and writing the imported design again gives the same file. Each
 * difference, and each saved fact the format cannot hold, is a caveat. The
 * reader is MekStation's own importer; other programs may read differently.
 * Capital ships stay view-only.
 */

import type { IUnitContract } from '@/types/contracts';
import type { UnitState } from '@/unit-editor/unitState';

import { getBlkExportService } from '@/services/conversion/BlkExportServiceCore';
import { namesUnknownToMegaMek } from '@/services/conversion/exportedItemName';
import { getMTFExportService } from '@/services/conversion/MTFExportService';
import { isSavedDesignVersion } from '@/types/unit/UnitDefinition';
import { isUnitFamily, type UnitFamily } from '@/types/unit/UnitIndex';
import { tooManyFieldGunRounds } from '@/utils/construction/infantry/fieldGuns';
import {
  getEditorSaveEra,
  serializeCustomUnitState,
} from '@/utils/serialization/CustomUnitSerializer';

import type {
  FamilyEditorState,
  ILoadUnitResult,
  IRawSerializedUnit,
} from './unitLoaderService/types';

import { importBLKDefinition } from './importBLKDefinition';
import { importMTFDefinition } from './importMTFDefinition';
import {
  getUnitDesignExportFamily,
  getUnitDesignExportFilename,
  getUnitDesignExportFormat,
  getUnitDesignExportUnavailableReason,
  UNIT_DESIGN_EXPORT_READ_ONLY_MESSAGE as READ_ONLY_MESSAGE,
  UnitDesignExportFormat,
  type IUnitDesignExportSource,
} from './unitDesignExportFormat';
import {
  hasMountList,
  listed,
  placementCaveats,
  rewriteCaveats,
  settingCaveats,
  type IWritten,
} from './unitDesignExportReadBack';
import { UNIT_DEFINITION_FAMILIES } from './unitLoaderService/definitionTypes';
import {
  mapFamilyState,
  UnitLoaderService,
} from './unitLoaderService/unitLoader';

export enum UnitDesignExportRefusal {
  /** Capital ships are imported and viewed, never written. */
  READ_ONLY_FAMILY = 'read-only-family',
  UNSUPPORTED_UNIT_TYPE = 'unsupported-unit-type',
  /** The page names no saved revision, or the load answered for another design. */
  UNKNOWN_IDENTITY = 'unknown-identity',
  /** The library holds a different revision than the page shows. */
  STALE_REVISION = 'stale-revision',
  LOAD_FAILED = 'load-failed',
  EXPORT_FAILED = 'export-failed',
  /** MekStation could not import the file it just wrote. */
  READ_BACK_FAILED = 'read-back-failed',
  /** The file imports as a different chassis, model, type or tonnage. */
  IDENTITY_MISMATCH = 'identity-mismatch',
}

export interface IUnitDesignExportFile {
  readonly format: UnitDesignExportFormat;
  readonly filename: string;
  readonly mimeType: 'text/plain';
  readonly content: string;
}

export interface IUnitDesignExportReady {
  readonly status: 'ready';
  readonly file: IUnitDesignExportFile;
  /** True only when every read-back check matched and no saved fact was left out. */
  readonly readBackMatches: boolean;
  /** Plain-language differences between the saved design and the file. */
  readonly caveats: readonly string[];
  /** The checks that ran, including what each one cannot see. */
  readonly checked: readonly string[];
}

export interface IUnitDesignExportRefused {
  readonly status: 'refused';
  readonly reason: UnitDesignExportRefusal;
  readonly format?: UnitDesignExportFormat;
  readonly message: string;
  readonly details: readonly string[];
}

export type UnitDesignExportResult =
  | IUnitDesignExportReady
  | IUnitDesignExportRefused;

export interface IUnitDesignExportLoader {
  loadCustomUnit(id: string, family: UnitFamily): Promise<ILoadUnitResult>;
  mapToUnitState(
    definition: IRawSerializedUnit,
    isCanonical: boolean,
  ): UnitState;
}

const LOAD_FAILED_MESSAGE =
  'This saved design could not be loaded, so no file was written.';
const UNKNOWN_IDENTITY_MESSAGE =
  'MekStation cannot tell which saved revision this page shows, so no file was written. Reload the page and try again.';

// Each check names what is compared, not whether it matched: the caveats
// carry the result.
const IDENTITY_CHECK = 'Chassis, model, unit type and recorded tonnage.';
const MECH_PLACEMENT_CHECK = "Each mount's item, location and critical slots.";
const BLK_PLACEMENT_CHECK =
  "Each mount's item and location. BLK has no slot numbers. Names match by letters and digits.";
const NO_MOUNTS_CHECK = 'Weapons compared as settings.';
const SETTINGS_CHECK = 'Construction settings, excluding library metadata.';
const REWRITE_CHECK =
  'Re-export after import in MekStation. Other programs may differ.';

function refused(
  reason: UnitDesignExportRefusal,
  message: string,
  details: readonly string[] = [],
  format?: UnitDesignExportFormat,
): IUnitDesignExportRefused {
  return { status: 'refused', reason, message, details, format };
}

/** What MekStation makes of the written file: its text written again, and its editor state. */
interface IReadBack {
  readonly written: IWritten;
  readonly state?: object;
}

/** One design written once, plus how to read its file back into the editor. */
interface IDesignWrite {
  readonly written: IWritten;
  readonly unitType: string;
  /** The saved editor state, compared with the state read from the file. */
  readonly state: object;
  readonly placementCheck: string;
  readonly omissions: readonly string[];
  readonly readBack: (definition: IUnitContract) => IReadBack;
}

/** Writers report refusals as errors; a throw becomes one too. */
function guarded(write: () => IWritten): IWritten {
  try {
    return write();
  } catch (error) {
    return { errors: [error instanceof Error ? error.message : String(error)] };
  }
}

function writeMech(state: UnitState, source: IUnitDesignExportSource) {
  return guarded(() =>
    getMTFExportService().export(
      serializeCustomUnitState(state, {
        id: source.id,
        chassis: state.chassis,
        variant: state.model,
        era: getEditorSaveEra(state),
      }),
    ),
  );
}

function writeFamily(editor: FamilyEditorState): IWritten {
  if (editor.store === 'capital') return { errors: [READ_ONLY_MESSAGE] };
  return guarded(() => getBlkExportService().export(editor.state));
}

/** Saved facts the MTF writer has no line for. */
function mechOmissions(state: UnitState): string[] {
  const legacy = Object.keys(state.namedWeaponQuirks ?? {});
  return legacy.length === 0
    ? []
    : [
        `Weapon quirks saved without a slot are not written (${listed(legacy)}); MTF files place each weapon quirk by location and slot.`,
      ];
}

/** Our own reader knows these items, so reading the file back cannot tell. */
function unknownItems(state: object): string[] {
  const names = namesUnknownToMegaMek(state);
  return names.length === 0
    ? []
    : [
        `MegaMek does not know these items and leaves them out when it opens the file: ${names.join(', ')}.`,
      ];
}

function identityMismatch(
  definition: IUnitContract,
  source: IUnitDesignExportSource,
  unitType: string,
): string[] {
  const read = definition as IUnitContract & { readonly model?: string };
  // Personnel saves may carry no tonnage; the record column is then a
  // placeholder (projectCustomUnitMetadata), so only an explicit one counts.
  const stored = source.parsedData?.tonnage;
  const savedTonnage =
    typeof stored === 'number' && Number.isFinite(stored) ? stored : undefined;
  return [
    read.chassis !== source.chassis &&
      `chassis "${read.chassis}" instead of "${source.chassis}"`,
    read.model !== source.variant &&
      `model "${read.model}" instead of "${source.variant}"`,
    definition.unitType !== unitType &&
      `type ${definition.unitType} instead of ${unitType}`,
    savedTonnage !== undefined &&
      definition.tonnage !== savedTonnage &&
      `${definition.tonnage} tons instead of ${savedTonnage}`,
  ].filter((problem): problem is string => typeof problem === 'string');
}

/**
 * The load must answer for the design and revision on screen. The loader's
 * reference carries the id it read and the revision the library served.
 */
function revisionRefusal(
  loaded: ILoadUnitResult,
  source: IUnitDesignExportSource,
  format: UnitDesignExportFormat,
): IUnitDesignExportRefused | undefined {
  const served = loaded.sourceDefinition;
  if (served?.source !== 'custom' || served.id !== source.id)
    return refused(
      UnitDesignExportRefusal.UNKNOWN_IDENTITY,
      UNKNOWN_IDENTITY_MESSAGE,
      [
        `The library answered for ${served ? `"${served.id}"` : 'no saved design'}.`,
      ],
      format,
    );
  if (!isSavedDesignVersion(served.version))
    return refused(
      UnitDesignExportRefusal.UNKNOWN_IDENTITY,
      UNKNOWN_IDENTITY_MESSAGE,
      ['The library did not say which revision it served.'],
      format,
    );
  if (served.version === source.currentVersion) return undefined;
  return refused(
    UnitDesignExportRefusal.STALE_REVISION,
    served.version > source.currentVersion
      ? `This design was saved again (version ${served.version}) after this page showed version ${source.currentVersion}. Reload the page to download the version now in the library.`
      : `The library served version ${served.version}, but this page shows version ${source.currentVersion}. Reload the page and try again.`,
    [],
    format,
  );
}

function planMech(
  loaded: ILoadUnitResult,
  source: IUnitDesignExportSource,
  loader: IUnitDesignExportLoader,
): IDesignWrite | undefined {
  const state = loaded.state;
  if (!state) return undefined;
  return {
    written: writeMech(state, source),
    unitType: state.unitType,
    state,
    placementCheck: MECH_PLACEMENT_CHECK,
    omissions: mechOmissions(state),
    readBack: (definition) => {
      const copy = loader.mapToUnitState(
        definition as IRawSerializedUnit,
        false,
      );
      return { written: writeMech(copy, source), state: copy };
    },
  };
}

function planFamily(loaded: ILoadUnitResult): IDesignWrite | undefined {
  const editor = loaded.familyState;
  if (!editor || editor.store === 'capital') return undefined;
  return {
    written: writeFamily(editor),
    unitType: editor.state.unitType,
    state: editor.state,
    placementCheck:
      editor.store === 'battlearmor'
        ? BLK_PLACEMENT_CHECK +
          ' Includes trooper and anti-personnel assignments.'
        : hasMountList(editor.state)
          ? BLK_PLACEMENT_CHECK
          : NO_MOUNTS_CHECK,
    omissions: [],
    readBack: (definition) => {
      const family: unknown = definition.family;
      const store = isUnitFamily(family)
        ? UNIT_DEFINITION_FAMILIES[family].store
        : null;
      if (
        !isUnitFamily(family) ||
        !store ||
        store === 'battlemech' ||
        store === 'capital'
      )
        return { written: { errors: [`imported as ${definition.unitType}`] } };
      const copy = mapFamilyState(store, definition, {
        source: 'custom',
        id: definition.id,
        family,
      });
      return {
        written: writeFamily(copy),
        state: copy.store === 'capital' ? undefined : copy.state,
      };
    },
  };
}

function readBackOf(plan: IDesignWrite, definition: IUnitContract): IReadBack {
  try {
    return plan.readBack(definition);
  } catch (error) {
    return {
      written: {
        errors: [error instanceof Error ? error.message : String(error)],
      },
    };
  }
}

/**
 * Build the download for one saved design. Loads it exactly as Edit does,
 * confirms it is the revision on screen, writes it, and imports the written
 * file before offering it.
 */
export async function exportSavedUnitDesign(
  source: IUnitDesignExportSource,
  loader: IUnitDesignExportLoader = new UnitLoaderService(),
): Promise<UnitDesignExportResult> {
  const family = getUnitDesignExportFamily(source);
  const unavailable = getUnitDesignExportUnavailableReason(source);
  const format = getUnitDesignExportFormat(source);
  // A known family is unavailable only because it is view-only (capital).
  if (!family || !format)
    return refused(
      family
        ? UnitDesignExportRefusal.READ_ONLY_FAMILY
        : UnitDesignExportRefusal.UNSUPPORTED_UNIT_TYPE,
      unavailable ?? READ_ONLY_MESSAGE,
    );
  if (
    typeof source.id !== 'string' ||
    !source.id.trim() ||
    !isSavedDesignVersion(source.currentVersion)
  )
    return refused(
      UnitDesignExportRefusal.UNKNOWN_IDENTITY,
      UNKNOWN_IDENTITY_MESSAGE,
      [],
      format,
    );

  const loaded = await loader.loadCustomUnit(source.id, family);
  if (!loaded.success)
    return refused(
      UnitDesignExportRefusal.LOAD_FAILED,
      LOAD_FAILED_MESSAGE,
      loaded.error ? [loaded.error] : [],
      format,
    );
  const stale = revisionRefusal(loaded, source, format);
  if (stale) return stale;
  if (loaded.familyState?.store === 'capital')
    return refused(
      UnitDesignExportRefusal.READ_ONLY_FAMILY,
      READ_ONLY_MESSAGE,
      [],
      format,
    );
  const plan =
    format === UnitDesignExportFormat.MTF
      ? planMech(loaded, source, loader)
      : planFamily(loaded);
  if (!plan)
    return refused(
      UnitDesignExportRefusal.LOAD_FAILED,
      LOAD_FAILED_MESSAGE,
      [],
      format,
    );

  const content = plan.written.content;
  if (content === undefined || plan.written.errors.length > 0)
    return refused(
      UnitDesignExportRefusal.EXPORT_FAILED,
      `MekStation cannot write this design as a ${format.toUpperCase()} file yet.`,
      plan.written.errors,
      format,
    );

  const imported =
    format === UnitDesignExportFormat.MTF
      ? await importMTFDefinition(content)
      : await importBLKDefinition(content);
  if (!imported.success) {
    const rounds = tooManyFieldGunRounds(plan.state);
    return refused(
      UnitDesignExportRefusal.READ_BACK_FAILED,
      rounds ??
        'MekStation could not read back the file it wrote, so the download was stopped.',
      rounds
        ? []
        : [imported.error.message, ...(imported.error.validationErrors ?? [])],
      format,
    );
  }
  const mismatch = identityMismatch(
    imported.data.definition,
    source,
    plan.unitType,
  );
  if (mismatch.length > 0)
    return refused(
      UnitDesignExportRefusal.IDENTITY_MISMATCH,
      'The written file reads back as a different unit, so the download was stopped.',
      mismatch,
      format,
    );

  const copy = readBackOf(plan, imported.data.definition);
  const caveats = [
    ...plan.omissions,
    ...unknownItems(plan.state),
    // Without a read-back state the rewrite caveat below says why.
    ...(copy.state
      ? [
          ...placementCaveats(plan.state, copy.state),
          ...settingCaveats(plan.state, copy.state),
        ]
      : []),
    ...rewriteCaveats(content, copy.written),
  ];
  return {
    status: 'ready',
    file: {
      format,
      filename: getUnitDesignExportFilename(
        source.chassis,
        source.variant,
        format,
      ),
      mimeType: 'text/plain',
      content,
    },
    readBackMatches: caveats.length === 0,
    caveats,
    checked: [
      IDENTITY_CHECK,
      plan.placementCheck,
      SETTINGS_CHECK,
      REWRITE_CHECK,
    ],
  };
}
