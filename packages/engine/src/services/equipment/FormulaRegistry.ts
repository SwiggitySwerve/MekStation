/**
 * Formula Registry
 *
 * Layered registry for variable equipment formulas.
 * Layer 1: Standard formulas (variableEquipmentFormulas.ts, read-only)
 * Layer 2: Custom formulas (read-write, overrides standard), kept in the
 * storage the app passes in; see customFormulaStorage.ts
 *
 * @spec openspec/specs/equipment-services/spec.md
 */

import {
  IVariableFormulas,
  IStoredFormula,
  validateVariableFormulas,
} from '@/types/equipment/VariableEquipment';
import { logger } from '@/utils/logger';

import { ValidationError, StorageError } from '../common/errors';
import { VARIABLE_EQUIPMENT_FORMULAS } from './variableEquipmentFormulas';

/** Where custom formulas are kept between sessions. */
export interface ICustomFormulaStorage {
  /** Every saved formula. Rejects only when the storage cannot be opened. */
  load(): Promise<readonly IStoredFormula[]>;
  save(record: IStoredFormula): Promise<void>;
  remove(equipmentId: string): Promise<void>;
}

/**
 * Formula registry interface
 */
export interface IFormulaRegistry {
  initialize(): Promise<void>;
  getFormulas(equipmentId: string): IVariableFormulas | undefined;
  isVariable(equipmentId: string): boolean;
  getRequiredContext(equipmentId: string): readonly string[];
  getAllVariableEquipmentIds(): string[];

  // Custom formula management
  registerCustomFormulas(
    equipmentId: string,
    formulas: IVariableFormulas,
  ): Promise<void>;
  unregisterCustomFormulas(equipmentId: string): Promise<void>;
  getCustomFormulaIds(): string[];
}

/**
 * Formula Registry implementation
 */
export class FormulaRegistry implements IFormulaRegistry {
  private customFormulas: Map<string, IVariableFormulas> = new Map();
  private initialized = false;

  constructor(private storage?: ICustomFormulaStorage) {}

  /** Give the shared registry its storage, before `initialize`. */
  useStorage = (storage: ICustomFormulaStorage): void => {
    this.storage = storage;
  };

  /**
   * Initialize the registry and load custom formulas from storage
   */
  initialize = async (): Promise<void> => {
    if (this.initialized) {
      return;
    }

    try {
      for (const record of (await this.storage?.load()) ?? []) {
        this.customFormulas.set(record.equipmentId, record.formulas);
      }
      this.initialized = true;
    } catch (error) {
      // If storage fails, continue with standard formulas only
      logger.warn('Failed to load custom formulas:', error);
      this.initialized = true;
    }
  };

  /**
   * Get formulas for an equipment ID
   * Custom formulas override builtin
   */
  getFormulas = (equipmentId: string): IVariableFormulas | undefined => {
    // Check custom first (overrides builtin)
    const custom = this.customFormulas.get(equipmentId);
    if (custom) {
      return custom;
    }

    // Fall back to standard variable equipment formulas
    return VARIABLE_EQUIPMENT_FORMULAS[equipmentId];
  };

  /**
   * Check if equipment is variable (has formulas in registry)
   */
  isVariable = (equipmentId: string): boolean => {
    return this.getFormulas(equipmentId) !== undefined;
  };

  /**
   * Get required context fields for equipment
   */
  getRequiredContext = (equipmentId: string): readonly string[] => {
    const formulas = this.getFormulas(equipmentId);
    return formulas?.requiredContext ?? [];
  };

  /**
   * Get all variable equipment IDs (standard + custom)
   */
  getAllVariableEquipmentIds = (): string[] => {
    const standardIds = Object.keys(VARIABLE_EQUIPMENT_FORMULAS);
    const customIds = Array.from(this.customFormulas.keys());

    // Combine and deduplicate
    return Array.from(new Set(standardIds.concat(customIds)));
  };

  /**
   * Register custom formulas for an equipment ID
   */
  registerCustomFormulas = async (
    equipmentId: string,
    formulas: IVariableFormulas,
  ): Promise<void> => {
    // Validate formulas
    const errors = validateVariableFormulas(formulas);
    if (errors.length > 0) {
      throw new ValidationError(`Invalid formulas for ${equipmentId}`, errors);
    }

    // Store in memory
    this.customFormulas.set(equipmentId, formulas);

    // Persist; without storage the change is refused, not silently lost
    try {
      await this.saveCustomFormula(equipmentId, formulas);
    } catch (error) {
      // Roll back memory change on storage failure
      this.customFormulas.delete(equipmentId);
      throw new StorageError(`Failed to persist formulas for ${equipmentId}`, {
        error: String(error),
      });
    }
  };

  /**
   * Unregister custom formulas for an equipment ID
   */
  unregisterCustomFormulas = async (equipmentId: string): Promise<void> => {
    // Remove from memory
    const existed = this.customFormulas.delete(equipmentId);

    if (!existed) {
      return; // Nothing to unregister
    }

    // Remove from storage
    try {
      await this.storage?.remove(equipmentId);
    } catch (error) {
      logger.warn(
        `Failed to delete persisted formulas for ${equipmentId}:`,
        error,
      );
    }
  };

  /**
   * Get all custom formula equipment IDs
   */
  getCustomFormulaIds = (): string[] => {
    return Array.from(this.customFormulas.keys());
  };

  // ============================================================================
  // PERSISTENCE HELPERS
  // ============================================================================

  private async saveCustomFormula(
    equipmentId: string,
    formulas: IVariableFormulas,
  ): Promise<void> {
    const record: IStoredFormula = {
      equipmentId,
      formulas,
      createdAt: Date.now(),
      modifiedAt: Date.now(),
    };

    if (!this.storage) throw new Error('No custom formula storage');
    await this.storage.save(record);
  }
}

// Singleton instance
export const formulaRegistry = new FormulaRegistry();
