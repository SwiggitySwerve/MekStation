/**
 * Campaign refit editor source: the roster unit's verified assigned copy.
 *
 * A unit enrolled with a design reference opens the copy the campaign stored
 * for it, read through `fetchAssignedDesign` (which checks the identity on the
 * server), validated at the unit-definition boundary and mapped by the same
 * loader the library uses. Its per-location armor, tech base, equipment
 * identities and positions and pinned custom version are kept; nothing from
 * the live library or catalog, and no template, stands in for it.
 *
 * - `legacy`: the unit has no design reference, or the server reports no
 *   assignment. Only these keep the legacy template editor.
 * - `assigned`: an editor state built from the copy.
 * - `refused`: the copy is missing, invalid or of a family the refit editor
 *   cannot open. Nothing is built and nothing is written.
 *
 * @spec openspec/changes/preserve-design-and-campaign-unit-identity/specs/unit-entity-model/spec.md
 * @spec openspec/specs/campaign-refit-and-prestige/spec.md
 */

import type { UnitState } from '@/stores/unitState';
import type {
  AssignedDesignResult,
  AssignedDesignUnit,
} from '@/types/campaign/AssignedDesign';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { RulesLevel } from '@/types/enums/RulesLevel';
import type { IUnitDefinitionReference } from '@/types/unit/UnitDefinition';
import type { MechBuildConfig } from '@/utils/construction/constructionRules/types';

import { fetchAssignedDesign } from '@/services/campaignPersistence/fetchAssignedDesign';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { EquipmentRegistryNotReadyError } from '@/services/equipment/EquipmentRegistryNotReadyError';
import {
  unitLoaderService,
  type IRawSerializedUnit,
} from '@/services/units/unitLoaderService';
import { UNIT_DEFINITION_FAMILIES } from '@/services/units/unitLoaderService/definitionTypes';
import { loadUnitDefinition } from '@/services/units/unitLoaderService/loadUnitDefinition';
import { isSavedDesignVersion } from '@/types/unit/UnitDefinition';
import { parseUnitReference, type UnitFamily } from '@/types/unit/UnitIndex';

import {
  countRefitConfigurationChanges,
  extractMechBuildConfigFromUnitState,
} from './campaignCustomizerSession';

export type CampaignRefitDesignLoad =
  | { readonly kind: 'legacy' }
  | { readonly kind: 'assigned'; readonly state: UnitState }
  | { readonly kind: 'refused'; readonly message: string };

export type AssignedRefitBaseline =
  | {
      readonly kind: 'ready';
      readonly currentConfiguration: MechBuildConfig;
    }
  | { readonly kind: 'refused'; readonly message: string };

export interface LoadCampaignRefitDesignParams {
  readonly campaignId: string;
  readonly unit: IRosterUnitProjection;
  readonly editorUnitId: string;
  readonly rulesLevel: RulesLevel;
  readonly read?: (
    campaignId: string,
    unit: AssignedDesignUnit,
  ) => Promise<AssignedDesignResult>;
  readonly prepareEquipment?: () => Promise<void>;
}

function refused(message: string): CampaignRefitDesignLoad {
  return { kind: 'refused', message };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The same readiness the library loader requires before mapping a mech. */
async function prepareEditorEquipment(): Promise<void> {
  const registry = getEquipmentRegistry();
  const outcome = await registry.initialize();
  if (outcome !== 'ready') {
    throw new EquipmentRegistryNotReadyError(
      'loadCampaignRefitDesign',
      registry.getError(),
    );
  }
  await getEquipmentLookupService().initialize();
}

function familyOf(unitRef: string): UnitFamily | null {
  try {
    return parseUnitReference(unitRef).family ?? 'battlemechs';
  } catch {
    return null;
  }
}

async function mapBoundDesign(
  unit: IRosterUnitProjection,
  bound: Extract<AssignedDesignResult, { kind: 'bound' }>,
  family: UnitFamily,
  params: LoadCampaignRefitDesignParams,
): Promise<CampaignRefitDesignLoad> {
  const { id } = parseUnitReference(unit.unitRef ?? '', family);
  const reference: IUnitDefinitionReference = {
    source: bound.unitSource,
    id,
    ...(family !== 'battlemechs' ? { family } : {}),
  };
  const loaded = await loadUnitDefinition(
    { read: async () => bound.design },
    reference,
  );
  if (!loaded.success) {
    return refused(
      `The assigned design for ${unit.unitName} is invalid: ${loaded.error}`,
    );
  }
  // The server verified the copy against this pinned revision.
  const sourceDefinition: IUnitDefinitionReference =
    bound.unitSource === 'custom' && isSavedDesignVersion(unit.sourceVersion)
      ? { ...loaded.reference, version: unit.sourceVersion }
      : loaded.reference;
  await (params.prepareEquipment ?? prepareEditorEquipment)();
  const mapped = unitLoaderService.mapToUnitState(
    loaded.definition as IRawSerializedUnit,
    bound.unitSource === 'canonical',
    sourceDefinition,
  );
  return {
    kind: 'assigned',
    state: {
      ...mapped,
      id: params.editorUnitId,
      rulesLevel: params.rulesLevel,
      isModified: false,
    },
  };
}

/** Read and map the unit's assigned copy, or say why the editor cannot open it. */
export async function loadCampaignRefitDesign(
  params: LoadCampaignRefitDesignParams,
): Promise<CampaignRefitDesignLoad> {
  const { campaignId, unit } = params;
  if (!unit.unitRef) return { kind: 'legacy' };

  const family = familyOf(unit.unitRef);
  if (!family) {
    return refused(
      `${unit.unitName} has an unreadable design reference and cannot be refit.`,
    );
  }
  if (UNIT_DEFINITION_FAMILIES[family].store !== 'battlemech') {
    return refused(
      `${unit.unitName} is not a BattleMech, so the refit editor cannot open it.`,
    );
  }

  let result: AssignedDesignResult;
  try {
    result = await (params.read ?? fetchAssignedDesign)(campaignId, {
      unitId: unit.unitId,
      unitRef: unit.unitRef,
      unitSource: unit.unitSource,
      sourceVersion: unit.sourceVersion,
    });
  } catch (error) {
    return refused(`assigned design request failed: ${errorMessage(error)}`);
  }

  switch (result.kind) {
    case 'unbound':
      return { kind: 'legacy' };
    case 'refused':
      return refused(result.message);
    case 'bound':
      try {
        return await mapBoundDesign(unit, result, family, params);
      } catch (error) {
        return refused(
          `The assigned design for ${unit.unitName} could not be opened: ${errorMessage(error)}`,
        );
      }
    default: {
      const exhaustive: never = result;
      return exhaustive;
    }
  }
}

/**
 * The refit baseline for an assigned copy. A completed refit is stored only
 * as a build configuration; it is kept when the copy records the same build.
 * Otherwise the editor would have to guess armor placement and equipment, so
 * it refuses instead of replacing either the refit or the copy.
 */
export function resolveAssignedRefitBaseline(
  state: UnitState,
  appliedRefit: MechBuildConfig | undefined,
): AssignedRefitBaseline {
  const assigned = extractMechBuildConfigFromUnitState(state);
  if (!appliedRefit) return { kind: 'ready', currentConfiguration: assigned };
  if (countRefitConfigurationChanges(appliedRefit, assigned) === 0) {
    return { kind: 'ready', currentConfiguration: appliedRefit };
  }
  return {
    kind: 'refused',
    message:
      'The applied refit differs from the assigned design, and the editor cannot place its armor and equipment without guessing.',
  };
}
