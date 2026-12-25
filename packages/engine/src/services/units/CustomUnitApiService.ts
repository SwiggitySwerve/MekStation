/**
 * Custom Unit API Service
 *
 * Client-side service for interacting with the custom units REST API.
 * Provides CRUD operations, version management, and canonical unit protection.
 */

import {
  type ICustomUnitIndexEntry,
  type IVersionMetadata,
  type ISerializedUnitEnvelope,
  type ICloneNameSuggestion,
  type IUnitOperationResult,
  UnitErrorCode,
} from '@/types/persistence/UnitPersistence';
import { loadJson, refusalText } from '@/utils/loadJson';

import type { IFullUnit } from './CanonicalUnitService';

import { getCanonicalUnitService } from './CanonicalUnitService';
import {
  parseCustomUnitDetailsResponse,
  parseUnitImportResponse,
} from './customUnitApiResponse';

/**
 * API Response types
 */
interface IUnitListResponse {
  readonly units: readonly ICustomUnitIndexEntry[];
}

interface IUnitCreateResponse {
  readonly data?: { id: string; version: number };
  readonly error?: { message: string; errorCode?: string };
}

interface IUnitUpdateResponse extends IUnitCreateResponse {
  readonly kind?: string;
  readonly currentVersion?: unknown;
}

/** The stored version a 409 conflict body names; undefined for any other reply. */
function readConflictVersion(
  status: number,
  body: { readonly kind?: string; readonly currentVersion?: unknown },
): number | undefined {
  const { kind, currentVersion } = body;
  return status === 409 &&
    kind === 'conflict' &&
    typeof currentVersion === 'number' &&
    Number.isSafeInteger(currentVersion)
    ? currentVersion
    : undefined;
}

/**
 * Save result
 */
export interface ISaveResult {
  readonly success: boolean;
  readonly id?: string;
  readonly version?: number;
  readonly error?: string;
  readonly requiresRename?: boolean;
  readonly suggestedName?: ICloneNameSuggestion;
  readonly validationErrors?: readonly string[];
  readonly warnings?: readonly string[];
  /** Import only: construction diagnostics saved with the imported unit. */
  readonly constructionWarnings?: readonly string[];
  /** Set when a `baseVersion` save was refused because the unit moved on. */
  readonly conflict?: { readonly currentVersion: number };
}

/**
 * Version history entry with full data
 */
export interface IVersionWithData {
  readonly version: number;
  readonly savedAt: string;
  readonly notes: string | null;
  readonly revertSource: number | null;
  readonly data: IFullUnit;
}

/**
 * Custom Unit API Service interface
 */
export interface ICustomUnitApiService {
  // CRUD
  list(): Promise<readonly ICustomUnitIndexEntry[]>;
  getById(id: string): Promise<IFullUnit | null>;
  create(
    unit: IFullUnit,
    chassis: string,
    variant: string,
    notes?: string,
  ): Promise<ISaveResult>;
  save(
    id: string,
    unit: IFullUnit,
    notes?: string,
    baseVersion?: number,
  ): Promise<ISaveResult>;
  delete(id: string): Promise<IUnitOperationResult>;

  // Canonical protection
  isCanonical(chassis: string, variant: string): Promise<boolean>;
  suggestCloneName(
    chassis: string,
    variant: string,
  ): Promise<ICloneNameSuggestion>;
  checkSaveAllowed(unit: IFullUnit, originalId?: string): Promise<ISaveResult>;

  // Version management
  getVersionHistory(id: string): Promise<readonly IVersionMetadata[]>;
  getVersion(id: string, version: number): Promise<IVersionWithData | null>;
  revert(
    id: string,
    targetVersion: number,
    notes?: string,
    baseVersion?: number,
  ): Promise<IUnitOperationResult>;

  // Export/Import
  exportUnit(id: string): Promise<ISerializedUnitEnvelope | null>;
  importUnit(
    data: ISerializedUnitEnvelope | Record<string, unknown>,
  ): Promise<ISaveResult>;
}

/**
 * API base URL
 */
const API_BASE = '/api/units';

/**
 * Custom Unit API Service implementation
 */
export class CustomUnitApiService implements ICustomUnitApiService {
  /**
   * List all custom units
   */
  list = async (): Promise<readonly ICustomUnitIndexEntry[]> => {
    const data = await loadJson<IUnitListResponse>(
      'Your saved designs could not be loaded',
      `${API_BASE}/custom`,
    );
    return data.units;
  };

  /**
   * Get a custom unit by ID
   */
  getById = async (id: string): Promise<IFullUnit | null> => {
    const response = await fetch(
      `${API_BASE}/custom/${encodeURIComponent(id)}`,
    );

    if (response.status === 404) {
      return null;
    }

    if (!response.ok) {
      throw new Error(
        await refusalText(response, 'The saved design could not be loaded'),
      );
    }

    const data = parseCustomUnitDetailsResponse(await response.json());
    if (data.id !== id) {
      throw new Error(
        'The library returned a different saved design. Reload the page and try again.',
      );
    }

    // Convert API response to IFullUnit format
    return {
      ...(data.parsedData as IFullUnit),
      id: data.id,
      chassis: data.chassis,
      variant: data.variant,
      currentVersion: data.currentVersion,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
    } as IFullUnit;
  };

  /**
   * Create a new custom unit
   */
  create = async (
    unit: IFullUnit,
    chassis: string,
    variant: string,
    notes?: string,
  ): Promise<ISaveResult> => {
    // Check if name is already taken
    const existingCustom = await this.findByName(chassis, variant);
    if (existingCustom) {
      const suggestion = await this.suggestCloneName(chassis, variant);
      return {
        success: false,
        error: `Unit "${chassis} ${variant}" already exists`,
        requiresRename: true,
        suggestedName: suggestion,
      };
    }

    const response = await fetch(`${API_BASE}/custom`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chassis,
        variant,
        data: { ...unit, chassis, variant },
        notes,
      }),
    });

    const result = (await response.json()) as IUnitCreateResponse;

    if (!response.ok) {
      return {
        success: false,
        error: result.error?.message || 'Failed to create unit',
        requiresRename: result.error?.errorCode === 'DUPLICATE_NAME',
      };
    }

    return {
      success: true,
      id: result.data?.id,
      version: result.data?.version,
    };
  };

  /**
   * Save (update) an existing custom unit. With `baseVersion` the server
   * writes only if the unit is still at that version; otherwise the result
   * carries `conflict` and nothing was written.
   */
  save = async (
    id: string,
    unit: IFullUnit,
    notes?: string,
    baseVersion?: number,
  ): Promise<ISaveResult> => {
    const response = await fetch(
      `${API_BASE}/custom/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          data: unit,
          notes,
          ...(baseVersion === undefined ? {} : { baseVersion }),
        }),
      },
    );

    const result = (await response.json()) as IUnitUpdateResponse;

    if (!response.ok) {
      const error = result.error?.message || 'Failed to save unit';
      const currentVersion = readConflictVersion(response.status, result);
      if (currentVersion !== undefined) {
        return { success: false, error, conflict: { currentVersion } };
      }
      return { success: false, error };
    }

    return {
      success: true,
      id: result.data?.id,
      version: result.data?.version,
    };
  };

  /**
   * Delete a custom unit
   */
  delete = async (id: string): Promise<IUnitOperationResult> => {
    const response = await fetch(
      `${API_BASE}/custom/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
      },
    );

    const result = (await response.json()) as {
      data?: { id: string };
      error?: { message: string; errorCode?: string };
    };

    if (response.ok && result.data) {
      return { success: true, data: { id: result.data.id } };
    }
    return {
      success: false,
      error: { message: result.error?.message || 'Failed to delete' },
    };
  };

  /**
   * Check if a chassis/variant combination is a canonical unit
   */
  isCanonical = async (chassis: string, variant: string): Promise<boolean> => {
    const index = await getCanonicalUnitService().getIndex();
    const normalizedName = `${chassis} ${variant}`.toLowerCase();

    return index.some(
      (entry) =>
        `${entry.chassis} ${entry.variant}`.toLowerCase() === normalizedName,
    );
  };

  /**
   * Get a suggested clone name
   */
  suggestCloneName = async (
    chassis: string,
    variant: string,
  ): Promise<ICloneNameSuggestion> => {
    const response = await fetch(`${API_BASE}/custom/suggest-name`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chassis, variant }),
    });

    if (!response.ok) {
      // Fallback to client-side suggestion
      return {
        chassis,
        variant,
        suggestedVariant: `${variant}-Custom-1`,
      };
    }

    return response.json() as Promise<ICloneNameSuggestion>;
  };

  /**
   * Check if saving is allowed and get rename suggestion if needed
   */
  checkSaveAllowed = async (
    unit: IFullUnit,
    originalId?: string,
  ): Promise<ISaveResult> => {
    const chassis = unit.chassis;
    const variant = unit.variant;

    // If this is an existing custom unit, saving is always allowed
    if (originalId?.startsWith('custom-')) {
      return { success: true };
    }

    // Check if it's a canonical unit
    const isCanon = await this.isCanonical(chassis, variant);
    if (isCanon) {
      const suggestion = await this.suggestCloneName(chassis, variant);
      return {
        success: false,
        error: 'Cannot overwrite canonical unit',
        requiresRename: true,
        suggestedName: suggestion,
      };
    }

    return { success: true };
  };

  /**
   * Get version history for a unit
   */
  getVersionHistory = async (
    id: string,
  ): Promise<readonly IVersionMetadata[]> => {
    const response = await fetch(
      `${API_BASE}/custom/${encodeURIComponent(id)}/versions`,
    );

    if (!response.ok) {
      throw new Error(
        await refusalText(response, 'The saved versions could not be loaded'),
      );
    }

    const data = (await response.json()) as { versions: IVersionMetadata[] };
    return data.versions;
  };

  /**
   * Get a specific version of a unit
   */
  getVersion = async (
    id: string,
    version: number,
  ): Promise<IVersionWithData | null> => {
    const response = await fetch(
      `${API_BASE}/custom/${encodeURIComponent(id)}/versions/${version}`,
    );

    if (response.status === 404) {
      return null;
    }

    if (!response.ok) {
      throw new Error(
        await refusalText(response, 'The saved version could not be loaded'),
      );
    }

    const data = (await response.json()) as {
      version: number;
      savedAt: string;
      notes: string | null;
      revertSource: number | null;
      parsedData: IFullUnit;
    };

    return {
      version: data.version,
      savedAt: data.savedAt,
      notes: data.notes,
      revertSource: data.revertSource,
      data: data.parsedData,
    };
  };

  /**
   * Revert a unit to a previous version. With `baseVersion` the server writes
   * only if the unit is still at that version; otherwise the error carries
   * `VERSION_CONFLICT` with the stored version and nothing was written.
   */
  revert = async (
    id: string,
    targetVersion: number,
    notes?: string,
    baseVersion?: number,
  ): Promise<IUnitOperationResult> => {
    const response = await fetch(
      `${API_BASE}/custom/${encodeURIComponent(id)}/revert/${targetVersion}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notes, baseVersion }),
      },
    );

    // The route answers a refusal as `{error: {message}}` and a bad request or
    // thrown error as `{error: string}`.
    const result = (await response.json()) as {
      data?: { id: string; version?: number };
      error?: string | { message: string; errorCode?: string };
      kind?: string;
      currentVersion?: unknown;
    };

    if (response.ok && result.data) {
      return {
        success: true,
        data: { id: result.data.id, version: result.data.version },
      };
    }
    const reason =
      typeof result.error === 'string' ? result.error : result.error?.message;
    const currentVersion = readConflictVersion(response.status, result);
    return {
      success: false,
      error: {
        message: reason || 'Failed to revert',
        ...(currentVersion === undefined
          ? {}
          : { errorCode: UnitErrorCode.VERSION_CONFLICT, currentVersion }),
      },
    };
  };

  /**
   * Export a unit as JSON envelope
   */
  exportUnit = async (id: string): Promise<ISerializedUnitEnvelope | null> => {
    const response = await fetch(
      `${API_BASE}/custom/${encodeURIComponent(id)}/export`,
    );

    if (response.status === 404) {
      return null;
    }

    if (!response.ok) {
      throw new Error(
        await refusalText(response, 'The design could not be exported'),
      );
    }

    return response.json() as Promise<ISerializedUnitEnvelope>;
  };

  /**
   * Import JSON or an explicit native-source payload.
   */
  importUnit = async (
    data: ISerializedUnitEnvelope | Record<string, unknown>,
  ): Promise<ISaveResult> => {
    const response = await fetch(`${API_BASE}/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });

    return parseUnitImportResponse(
      await response.json(),
      response.ok,
      response.status,
    );
  };

  /**
   * Find a custom unit by name
   */
  private async findByName(
    chassis: string,
    variant: string,
  ): Promise<ICustomUnitIndexEntry | null> {
    const units = await this.list();
    const normalizedName = `${chassis} ${variant}`.toLowerCase();

    return (
      units.find(
        (unit) =>
          `${unit.chassis} ${unit.variant}`.toLowerCase() === normalizedName,
      ) || null
    );
  }
}

// Singleton instance
export const customUnitApiService = new CustomUnitApiService();
