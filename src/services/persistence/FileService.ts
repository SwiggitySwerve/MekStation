/**
 * File Service
 *
 * Export JSON and prepare JSON or native source files for unit import.
 */

import {
  createSingleton,
  type SingletonFactory,
} from '@/services/core/createSingleton';
import { FileError } from '@/services/core/errors';
import {
  IImportResult,
  IValidationResult,
  validResult,
  invalidResult,
  ValidationSeverity,
} from '@/services/core/types';

/**
 * File service interface
 */
export interface IFileService {
  exportUnit(unit: unknown, filename?: string): void;
  exportBatch(units: unknown[], filename?: string): Promise<void>;
  importUnit(file: File): Promise<IImportResult>;
  importUnitList(file: File): Promise<IImportResult[] | null>;
  importBatch(files: File[]): Promise<IImportResult[]>;
  validateFile(file: File): Promise<IValidationResult>;
}

/**
 * File Service implementation
 */
export class FileService implements IFileService {
  /**
   * Export a single unit as JSON file download
   */
  exportUnit = (unit: unknown, filename?: string): void => {
    const unitObj = unit as {
      chassis?: string;
      variant?: string;
      model?: string;
    };
    const defaultName = this.generateFilename(unitObj);
    const finalFilename = filename || defaultName;

    const json = JSON.stringify(unit, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    this.downloadBlob(blob, finalFilename);
  };

  /**
   * Download several units as one JSON file holding an array;
   * `importUnitList` reads it back.
   */
  exportBatch = async (units: unknown[], filename?: string): Promise<void> => {
    const finalFilename = filename || 'units-export.json';
    const json = JSON.stringify(units, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    this.downloadBlob(blob, finalFilename);
  };

  /**
   * Prepare a file for the import API. Native rules are parsed on the server.
   */
  importUnit = async (file: File): Promise<IImportResult> => {
    try {
      const text = await this.readFileAsText(file);
      const sourceFormat = file.name.toLowerCase().match(/\.(mtf|blk)$/)?.[1];
      if (sourceFormat) {
        return {
          success: true,
          filename: file.name,
          unit: { sourceFormat, sourceText: text },
        };
      }
      const parsed = this.parseJSON(text, file.name);

      if (!parsed.success) {
        return {
          success: false,
          filename: file.name,
          errors: [parsed.error],
        };
      }

      return this.prepareJSONUnit(parsed.data, file.name);
    } catch (error) {
      return {
        success: false,
        filename: file.name,
        errors: [error instanceof Error ? error.message : 'Unknown error'],
      };
    }
  };

  /**
   * Read a JSON file that holds an array of units or export envelopes (what
   * `exportBatch` writes): one result per entry, in file order. Returns null
   * for anything else, including a file that cannot be read or parsed, so
   * `importUnit` can handle it and report why.
   */
  importUnitList = async (file: File): Promise<IImportResult[] | null> => {
    try {
      const parsed = this.parseJSON(await this.readFileAsText(file), file.name);
      if (!parsed.success || !Array.isArray(parsed.data)) return null;
      return parsed.data.map((entry: unknown) =>
        this.prepareJSONUnit(entry, file.name),
      );
    } catch {
      return null;
    }
  };

  /**
   * Import multiple units from multiple files
   */
  importBatch = async (files: File[]): Promise<IImportResult[]> => {
    return Promise.all(files.map((file) => this.importUnit(file)));
  };

  /**
   * Validate a file without importing
   */
  validateFile = async (file: File): Promise<IValidationResult> => {
    try {
      // Check file extension
      if (!file.name.endsWith('.json')) {
        return invalidResult([
          {
            code: 'INVALID_EXTENSION',
            message: 'File must have .json extension',
            severity: ValidationSeverity.ERROR,
          },
        ]);
      }

      // Check file size (max 10MB)
      const MAX_SIZE = 10 * 1024 * 1024;
      if (file.size > MAX_SIZE) {
        return invalidResult([
          {
            code: 'FILE_TOO_LARGE',
            message: 'File exceeds maximum size of 10MB',
            severity: ValidationSeverity.ERROR,
          },
        ]);
      }

      const text = await this.readFileAsText(file);
      const parsed = this.parseJSON(text, file.name);

      if (!parsed.success) {
        return invalidResult([
          {
            code: 'INVALID_JSON',
            message: parsed.error,
            severity: ValidationSeverity.ERROR,
          },
        ]);
      }

      return this.validateUnitStructure(parsed.data);
    } catch (error) {
      return invalidResult([
        {
          code: 'READ_ERROR',
          message:
            error instanceof Error ? error.message : 'Failed to read file',
          severity: ValidationSeverity.ERROR,
        },
      ]);
    }
  };

  // ============================================================================
  // PRIVATE HELPERS
  // ============================================================================

  /** Check one parsed JSON unit, bare or in an export envelope. */
  private prepareJSONUnit(data: unknown, filename: string): IImportResult {
    const validation = this.validateUnitStructure(
      typeof data === 'object' &&
        data !== null &&
        'formatVersion' in data &&
        'unit' in data
        ? data.unit
        : data,
    );
    if (!validation.isValid) {
      return {
        success: false,
        filename,
        errors: validation.errors.map((e) => e.message),
      };
    }
    return { success: true, filename, unit: data };
  }

  private generateFilename(unit: {
    chassis?: string;
    variant?: string;
    model?: string;
  }): string {
    const chassis = unit.chassis || 'unknown';
    const variant = unit.variant || unit.model || 'variant';
    const safeChassis = chassis.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const safeVariant = variant.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    return `${safeChassis}-${safeVariant}.json`;
  }

  private downloadBlob(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  private async readFileAsText(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () =>
        reject(new FileError('Failed to read file', file.name));
      reader.readAsText(file);
    });
  }

  private parseJSON(
    text: string,
    filename: string,
  ): { success: true; data: unknown } | { success: false; error: string } {
    try {
      // JSON.parse returns any, but we treat it as unknown for type safety
      const data: unknown = JSON.parse(text);
      return { success: true, data };
    } catch {
      return { success: false, error: `Invalid JSON in ${filename}` };
    }
  }

  private validateUnitStructure(data: unknown): IValidationResult {
    const errors: {
      code: string;
      message: string;
      severity: ValidationSeverity;
    }[] = [];

    if (typeof data !== 'object' || data === null) {
      errors.push({
        code: 'INVALID_STRUCTURE',
        message: 'File must contain a JSON object',
        severity: ValidationSeverity.ERROR,
      });
      return invalidResult(errors);
    }

    const unit = data as Record<string, unknown>;

    // Check required fields
    if (!unit.id && !unit.chassis) {
      errors.push({
        code: 'MISSING_IDENTIFIER',
        message: 'Unit must have an id or chassis field',
        severity: ValidationSeverity.ERROR,
      });
    }

    if (unit.tonnage !== undefined && typeof unit.tonnage !== 'number') {
      errors.push({
        code: 'INVALID_TONNAGE',
        message: 'Tonnage must be a number',
        severity: ValidationSeverity.ERROR,
      });
    }

    if (errors.length > 0) {
      return invalidResult(errors);
    }

    return validResult();
  }
}

// Singleton instance with lazy initialization
const fileServiceFactory: SingletonFactory<FileService> = createSingleton(
  (): FileService => new FileService(),
);

export function getFileService(): FileService {
  return fileServiceFactory.get();
}
