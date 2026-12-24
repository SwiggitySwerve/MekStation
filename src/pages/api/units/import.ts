/**
 * Unit Import API - Import JSON, MTF, or supported BLK source
 *
 * POST /api/units/import - Import JSON or { sourceFormat: 'mtf' | 'blk', sourceText }
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import {
  initializeApiDatabase,
  rejectUnexpectedMethod,
  type ApiErrorResponse,
} from '@/api-routes/routeHelpers';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import { importMTFDefinition } from '@/services/units/importMTFDefinition';
import {
  getUnitDesignExportFormat,
  UnitDesignExportFormat,
} from '@/services/units/unitDesignExportFormat';
import { isLookUpOnlyDefinition } from '@/services/units/unitLoaderService/definitionTypes';
import { loadUnitDefinition } from '@/services/units/unitLoaderService/loadUnitDefinition';
import { getUnitRepository } from '@/services/units/UnitRepository';
import {
  ISerializedUnitEnvelope,
  IImportResult,
} from '@/types/persistence/UnitPersistence';
import { LOOK_UP_ONLY_REFUSAL, type UnitFamily } from '@/types/unit/UnitIndex';

/**
 * Expected format version
 */
const SUPPORTED_FORMAT_VERSIONS = ['1.0.0'];

/** Stand-in for the identity the repository allocates on create. */
const REOPEN_CHECK_ID = 'custom-import-check';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

/**
 * Field issues that would stop a saved JSON unit from reopening, or none.
 * A saved row reopens with its own id, chassis and variant over its data
 * (`CustomUnitApiService.getById`) and its saved `family`, defaulting to
 * BattleMechs (`UnitRepository` index), through `loadUnitDefinition`.
 */
async function reopenIssues(
  unitData: Record<string, unknown>,
  chassis: string,
  variant: string,
): Promise<string[]> {
  const loaded = await loadUnitDefinition(
    {
      read: async () => ({
        ...unitData,
        id: REOPEN_CHECK_ID,
        chassis,
        variant,
      }),
    },
    {
      source: 'custom',
      id: REOPEN_CHECK_ID,
      ...(unitData.family === undefined
        ? {}
        : { family: unitData.family as UnitFamily }),
    },
  );
  if (loaded.success) return [];
  return loaded.issues?.length
    ? loaded.issues.map(
        (issue) => `${issue.path || '<root>'}: ${issue.message}`,
      )
    : [loaded.error];
}

/**
 * Construction diagnostics the definition saves with itself: the BLK
 * handler's verdict (`blkSource.diagnostics`). The top-level
 * `validationErrors` is a parse-time copy of the same verdict
 * (`unitHandlerShared.ts`), so it is not read again. These describe the
 * saved design; they never refuse the import.
 */
function savedConstructionWarnings(
  definition: Record<string, unknown>,
): string[] {
  const source = isRecord(definition.blkSource) ? definition.blkSource : {};
  const diagnostics = isRecord(source.diagnostics) ? source.diagnostics : {};
  return [
    ...new Set([
      ...strings(diagnostics.errors),
      ...strings(diagnostics.warnings),
    ]),
  ];
}

/**
 * Response types
 */
type ImportResponse = IImportResult;

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<ImportResponse | ApiErrorResponse>,
): Promise<void> {
  if (!initializeApiDatabase(res)) return;

  if (rejectUnexpectedMethod(req, res, ['POST'])) return;

  const body: unknown = req.body;

  if (!body) {
    return res.status(400).json({
      error: 'Missing request body',
    });
  }
  if (typeof body !== 'object' || Array.isArray(body)) {
    return res.status(400).json({
      success: false,
      error: { message: 'Import request body must be an object' },
    });
  }

  try {
    // Determine if this is an envelope or raw unit data
    let unitData: Record<string, unknown>;
    let sourceWarnings: readonly string[] = [];
    let notes = 'Imported from JSON file';

    if ('sourceFormat' in body) {
      if (body.sourceFormat !== 'mtf' && body.sourceFormat !== 'blk') {
        return res.status(400).json({
          success: false,
          error: { message: 'Unsupported source format; expected mtf or blk' },
        });
      }
      const importDefinition =
        body.sourceFormat === 'blk' ? importBLKDefinition : importMTFDefinition;
      const imported = await importDefinition(
        'sourceText' in body ? body.sourceText : undefined,
      );
      if (!imported.success) return res.status(400).json(imported);
      unitData = imported.data.definition;
      if ('variant' in body) {
        if (typeof body.variant !== 'string' || !body.variant.trim()) {
          return res.status(400).json({
            success: false,
            error: { message: 'Missing or invalid field: variant' },
          });
        }
        const variant = body.variant.trim();
        unitData = { ...unitData, model: variant, variant };
      }
      sourceWarnings = imported.data.warnings;
      notes = `Imported from ${body.sourceFormat.toUpperCase()} file`;
    } else if ('formatVersion' in body && 'unit' in body) {
      // This is an envelope
      const envelope = body as ISerializedUnitEnvelope;

      // Validate format version
      if (!SUPPORTED_FORMAT_VERSIONS.includes(envelope.formatVersion)) {
        return res.status(400).json({
          success: false,
          error: {
            message: `Unsupported format version: ${envelope.formatVersion}. Supported versions: ${SUPPORTED_FORMAT_VERSIONS.join(', ')}`,
          },
        });
      }

      unitData = envelope.unit;
    } else {
      // This is raw unit data
      unitData = body as Record<string, unknown>;
    }

    if (isLookUpOnlyDefinition(unitData)) {
      return res.status(400).json({
        success: false,
        error: { message: LOOK_UP_ONLY_REFUSAL },
      });
    }

    // Validate required fields
    const validationErrors: string[] = [];

    if (!unitData.chassis || typeof unitData.chassis !== 'string') {
      validationErrors.push('Missing or invalid field: chassis');
    }

    // Accept either 'variant' or 'model' for compatibility
    const variant = (unitData.variant || unitData.model) as string | undefined;
    // BLK permits an explicit blank model. JSON backups retain that value
    // without the sourceFormat wrapper used for the original file upload.
    const blankBlkModel =
      unitData.model === '' &&
      typeof unitData.unitType === 'string' &&
      getUnitDesignExportFormat({ unitType: unitData.unitType }) ===
        UnitDesignExportFormat.BLK;
    if (!variant && !blankBlkModel) {
      validationErrors.push('Missing field: variant or model');
    }

    if (validationErrors.length > 0) {
      return res.status(400).json({
        success: false,
        error: {
          message: 'Validation failed',
          validationErrors,
        },
      });
    }

    const chassis = unitData.chassis as string;

    // MTF and BLK definitions already passed this boundary in their importer.
    if (!('sourceFormat' in body)) {
      // Legacy JSON may name the design only by `variant`; the unit contract
      // requires `model`. Copy it into the saved data so the unit reopens.
      // A present but malformed `model` is left for the contract to refuse.
      if (!('model' in unitData) && typeof unitData.variant === 'string') {
        unitData = { ...unitData, model: unitData.variant };
      }
      const issues = await reopenIssues(unitData, chassis, variant!);
      if (issues.length > 0) {
        return res.status(400).json({
          success: false,
          error: { message: 'Validation failed', validationErrors: issues },
        });
      }
    }

    const unitRepository = getUnitRepository();

    // Check for name conflict
    if (unitRepository.nameExists(chassis, variant!)) {
      const suggestion = unitRepository.suggestCloneName(chassis, variant!);
      return res.status(409).json({
        success: false,
        error: {
          message: `Unit "${chassis} ${variant}" already exists`,
          suggestedName:
            'sourceFormat' in body
              ? suggestion.suggestedVariant
              : `${suggestion.chassis} ${suggestion.suggestedVariant}`,
        },
      });
    }

    // Create the unit
    const result = unitRepository.create({
      chassis,
      variant: variant!,
      data: unitData,
      notes,
    });

    if (result.success) {
      const constructionWarnings = savedConstructionWarnings(unitData);
      return res.status(201).json({
        success: true,
        data: {
          unitId: result.data.id,
          ...(sourceWarnings.length ? { warnings: sourceWarnings } : {}),
          ...(constructionWarnings.length ? { constructionWarnings } : {}),
        },
      });
    } else {
      return res.status(400).json({
        success: false,
        error: { message: result.error.message },
      });
    }
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to import unit';
    return res.status(500).json({
      error: message,
    });
  }
}
