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
import { IImportResult } from '@/services/core/types';
import { downloadBlob } from '@/utils/downloadTextFile';

/**
 * File Service implementation
 */
export class FileService {
  /**
   * Download several units as one JSON file holding an array;
   * `importUnitList` reads it back.
   */
  exportBatch = async (units: unknown[], filename?: string): Promise<void> => {
    const finalFilename = filename || 'units-export.json';
    const json = JSON.stringify(units, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    downloadBlob(blob, finalFilename);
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

  // ============================================================================
  // PRIVATE HELPERS
  // ============================================================================

  /** Check one parsed JSON unit, bare or in an export envelope. */
  private prepareJSONUnit(data: unknown, filename: string): IImportResult {
    const errors = this.validateUnitStructure(
      typeof data === 'object' &&
        data !== null &&
        'formatVersion' in data &&
        'unit' in data
        ? data.unit
        : data,
    );
    if (errors.length > 0) {
      return { success: false, filename, errors };
    }
    return { success: true, filename, unit: data };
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

  /** What is wrong with the unit's structure; empty when nothing is. */
  private validateUnitStructure(data: unknown): string[] {
    if (typeof data !== 'object' || data === null) {
      return ['File must contain a JSON object'];
    }

    const unit = data as Record<string, unknown>;
    const errors: string[] = [];

    // Check required fields
    if (!unit.id && !unit.chassis) {
      errors.push('Unit must have an id or chassis field');
    }

    if (unit.tonnage !== undefined && typeof unit.tonnage !== 'number') {
      errors.push('Tonnage must be a number');
    }

    return errors;
  }
}

// Singleton instance with lazy initialization
const fileServiceFactory: SingletonFactory<FileService> = createSingleton(
  (): FileService => new FileService(),
);

export function getFileService(): FileService {
  return fileServiceFactory.get();
}
