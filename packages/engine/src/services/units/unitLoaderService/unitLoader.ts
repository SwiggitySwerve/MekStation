/**
 * Unit Loader Service - Main Service Class
 *
 * Core service for loading units from canonical or custom sources and
 * mapping them to UnitState format for the customizer.
 */
import type { IUnitContract } from '@/types/contracts';
import type { UnitFamily } from '@/types/unit/UnitIndex';
import type { UnitState } from '@/unit-editor/unitState';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { EquipmentRegistryNotReadyError } from '@/services/equipment/EquipmentRegistryNotReadyError';
import { isSavedDesignVersion } from '@/types/unit/UnitDefinition';
import { createDefaultInfantryState } from '@/unit-editor/infantryState';
import { getLoadedLineage } from '@/unit-editor/unitSaveLineage';
import {
  createEditorLibrarySaveReceipt,
  type UnitSaveEditor,
} from '@/unit-editor/unitSaveStateAdapters';
import { openedJumpJets } from '@/utils/construction/frankenJump';
import { mapInfantryDefinition } from '@/utils/construction/infantry/libraryMapping';
import { resolveMechOriginalBuildYear } from '@/utils/construction/validationYear';
import { withDesignQuirks } from '@/utils/serialization/designQuirks';
import { generateUUID } from '@/utils/uuid';

import type { IUnitDefinitionReference } from './definitionTypes';
import type {
  FamilyEditorState,
  IRawSerializedUnit,
  UnitSource,
  ILoadUnitResult,
} from './types';

import { mapAerospaceDefinitionToState } from './aerospaceDefinitionMapper';
import { mapCapitalDefinitionToView } from './capitalShipView';
import { mapTechBase, mapTechBaseMode } from './componentMappers';
import { createUnitSession } from './createUnitSession';
import {
  isDefinitionForFamily,
  UNIT_DEFINITION_FAMILIES,
} from './definitionTypes';
import { mapEquipmentWithDiagnostics } from './equipmentMapping';
import { wholeFrameSlots } from './frameSlotRecovery';
import { loadUnitDefinition } from './loadUnitDefinition';
import {
  installedMovementEnhancement,
  UnsupportedUnitConfigurationError,
} from './movementConfiguration';
import {
  isNativeMtfWithCriticalSlots,
  resolveMechFailedEquipment,
} from './mtfFailedEquipment';
import { normalizeUnitConfiguration } from './normalizeUnitConfiguration';
import {
  mapProtoMechDefinitionToState,
  mapBattleArmorDefinitionToState,
} from './smallUnitDefinitionMapper';
import { mapToVehicleState } from './vehicleMapping';

function unitLoadErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

/** Route a validated non-mech definition to its store mapper or read-only view. */
export function mapFamilyState(
  store: FamilyEditorState['store'],
  definition: IUnitContract,
  reference: IUnitDefinitionReference,
): FamilyEditorState {
  if (store === 'infantry') {
    const config = mapInfantryDefinition(definition);
    return {
      store,
      state: { ...createDefaultInfantryState(config), ...config },
    };
  }
  if (store === 'protomech')
    return { store, state: mapProtoMechDefinitionToState(definition) };
  if (store === 'battlearmor')
    return { store, state: mapBattleArmorDefinitionToState(definition) };
  if (store === 'capital') {
    return {
      store,
      state: mapCapitalDefinitionToView(definition, generateUUID(), reference),
    };
  }
  if (store === 'vehicle') {
    return { store, state: mapToVehicleState(definition) };
  }
  if (!isDefinitionForFamily('aerospace', definition)) {
    throw new UnsupportedUnitConfigurationError(
      `The aerospace editor cannot load ${definition.unitType} definitions`,
    );
  }
  return {
    store,
    state: mapAerospaceDefinitionToState(definition, {
      id: generateUUID(),
      createdAt: Date.now(),
    }),
  };
}

/** Record the opened definition's original through the one lineage rule. */
function withLoadedLineage<TEditor extends UnitSaveEditor>(
  editor: TEditor,
  definition: IUnitContract,
  reference: IUnitDefinitionReference,
): TEditor {
  const sourceDefinition = getLoadedLineage(
    definition.sourceDefinition,
    reference,
  );
  if (sourceDefinition === undefined) return editor;
  return { ...editor, state: { ...editor.state, sourceDefinition } };
}

/** Attach confirmed metadata after mapping; admission and loading remain unchanged. */
function withLoadedLibrarySave<TEditor extends UnitSaveEditor>(
  editor: TEditor,
  source: UnitSource,
  reference: IUnitDefinitionReference,
): TEditor {
  const version = reference.version;
  if (source !== 'custom' || !isSavedDesignVersion(version)) return editor;
  return {
    ...editor,
    state: {
      ...editor.state,
      librarySave: createEditorLibrarySaveReceipt(editor, {
        id: reference.id,
        version,
      }),
    },
  };
}

/**
 * Unit Loader Service
 */
export class UnitLoaderService {
  /**
   * Ensure equipment services are initialized for ID resolution
   */
  private async ensureEquipmentInitialized(): Promise<void> {
    // EquipmentRegistry is the single owner of equipment readiness.
    const registry = getEquipmentRegistry();
    const outcome = await registry.initialize();
    if (outcome !== 'ready') {
      throw new EquipmentRegistryNotReadyError(
        'UnitLoaderService',
        registry.getError(),
      );
    }

    // Initialize equipment lookup service against the verified official load.
    await getEquipmentLookupService().initialize();
  }

  async loadCanonicalUnit(
    id: string,
    family: UnitFamily = 'battlemechs',
  ): Promise<ILoadUnitResult> {
    return this.loadSource(id, 'canonical', family);
  }

  async loadCustomUnit(
    id: string,
    family: UnitFamily = 'battlemechs',
  ): Promise<ILoadUnitResult> {
    return this.loadSource(id, 'custom', family);
  }

  private async loadSource(
    id: string,
    source: UnitSource,
    family: UnitFamily,
  ): Promise<ILoadUnitResult> {
    const loaded = await loadUnitDefinition(family, id, source);
    if (!loaded.success) {
      return { success: false, error: loaded.error, errorCode: loaded.code };
    }

    const store = UNIT_DEFINITION_FAMILIES[loaded.family].store;
    if (store === null) {
      return {
        success: false,
        error: `The editor cannot load ${loaded.definition.unitType} definitions`,
        errorCode: 'unsupported-store-family',
      };
    }

    try {
      if (
        store === 'battlemech' ||
        store === 'vehicle' ||
        store === 'aerospace'
      ) {
        await this.ensureEquipmentInitialized();
      }
      if (store !== 'battlemech') {
        const editor = mapFamilyState(
          store,
          loaded.definition,
          loaded.reference,
        );
        return {
          success: true,
          familyState:
            editor.store === 'capital'
              ? editor
              : withLoadedLibrarySave(
                  withLoadedLineage(
                    editor,
                    loaded.definition,
                    loaded.reference,
                  ),
                  source,
                  loaded.reference,
                ),
          sourceDefinition: loaded.reference,
        };
      }
      const state = this.mapToUnitState(
        loaded.definition as IRawSerializedUnit,
        source === 'canonical',
        getLoadedLineage(loaded.definition.sourceDefinition, loaded.reference),
      );
      return {
        success: true,
        state: withLoadedLibrarySave(
          { store: 'battlemech', state },
          source,
          loaded.reference,
        ).state,
        sourceDefinition: loaded.reference,
      };
    } catch (error) {
      return {
        success: false,
        error: unitLoadErrorMessage(error, 'Failed to create unit editor'),
        errorCode:
          error instanceof UnsupportedUnitConfigurationError
            ? 'unsupported-configuration'
            : 'session-failed',
      };
    }
  }

  /**
   * Load a unit from either source
   */
  async loadUnit(
    id: string,
    source: UnitSource,
    family: UnitFamily = 'battlemechs',
  ): Promise<ILoadUnitResult> {
    if (source === 'canonical') {
      return this.loadCanonicalUnit(id, family);
    } else {
      return this.loadCustomUnit(id, family);
    }
  }

  /**
   * Map serialized unit JSON to UnitState
   */
  mapToUnitState(
    serialized: IRawSerializedUnit,
    isCanonical: boolean,
    sourceDefinition?: IUnitDefinitionReference,
  ): UnitState {
    const configuration = normalizeUnitConfiguration(serialized, []);
    const isNativeMtf = isNativeMtfWithCriticalSlots(serialized);
    const {
      equipment,
      unrecoveredCriticalSlots,
      sourceOnlyCriticalSlots: sourceOnlySlots,
      unresolvedEquipmentIds,
    } = mapEquipmentWithDiagnostics(
      serialized.equipment,
      mapTechBase(serialized.techBase),
      mapTechBaseMode(serialized.techBase),
      serialized.criticalSlots,
      serialized.tonnage,
      configuration.isOmni,
      configuration,
      {
        ignoreUnresolvedSummary: isNativeMtf,
        cellsAreSource: isNativeMtf || isCanonical,
      },
    );
    const failedEquipment = resolveMechFailedEquipment(
      serialized,
      unresolvedEquipmentIds,
    );
    const originalBuildYear = resolveMechOriginalBuildYear(serialized);
    // The loaded source writes these cells back, so a save does not lose them.
    const sourceOnlyKeys = new Set(
      sourceOnlySlots.map(({ location, slot }) => `${location}\0${slot}`),
    );
    const loaded = {
      ...createUnitSession(
        {
          ...configuration,
          jumpMP: openedJumpJets(
            {
              frankenStructure: configuration.frankenStructure,
              equipment,
              bvContext: { sourceOnlySlots },
              tonnage: configuration.tonnage,
            },
            configuration.jumpMP,
          ),
          enhancement: installedMovementEnhancement(
            configuration.enhancement,
            equipment,
            configuration.techBase,
          ),
          equipment: isCanonical
            ? equipment
            : wholeFrameSlots(equipment, configuration, sourceOnlySlots),
          bvContext: {
            ...configuration.bvContext,
            equipment,
            ...(sourceOnlySlots.length > 0 ? { sourceOnlySlots } : {}),
          },
        },
        { id: generateUUID(), createdAt: Date.now() },
        sourceDefinition ?? serialized.sourceDefinition,
      ),
      // Only cells a save will lose.
      unrecoveredCriticalSlots: unrecoveredCriticalSlots.filter(
        ({ location, slot }) => !sourceOnlyKeys.has(`${location}\0${slot}`),
      ),
      ...(originalBuildYear !== undefined ? { originalBuildYear } : {}),
      ...(failedEquipment.length > 0 ? { failedEquipment } : {}),
    };
    return withDesignQuirks(loaded, serialized);
  }
}

export const unitLoaderService = new UnitLoaderService();
