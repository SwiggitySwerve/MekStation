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
 * A unit from a save older than the copies has a reference but no copy. It
 * opens the catalog or library design a battle would load for it: a finished
 * refit becomes the unit's design, so a template would strip its weapons.
 *
 * - `legacy`: the unit has no design reference. Only these keep the legacy
 *   template editor.
 * - `assigned`: an editor state built from the unit's design.
 * - `refused`: the design is missing, invalid or of a family the refit editor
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

import { fetchAssignedDesign } from '@/services/campaignPersistence/fetchAssignedDesign';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { EquipmentRegistryNotReadyError } from '@/services/equipment/EquipmentRegistryNotReadyError';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import {
  unitLoaderService,
  type IRawSerializedUnit,
} from '@/services/units/unitLoaderService';
import { UNIT_DEFINITION_FAMILIES } from '@/services/units/unitLoaderService/definitionTypes';
import { loadUnitDefinition } from '@/services/units/unitLoaderService/loadUnitDefinition';
import { isSavedDesignVersion } from '@/types/unit/UnitDefinition';
import { parseUnitReference, type UnitFamily } from '@/types/unit/UnitIndex';

export type CampaignRefitDesignLoad =
  | { readonly kind: 'legacy' }
  | { readonly kind: 'assigned'; readonly state: UnitState }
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

interface EditorDesign {
  readonly unitSource: 'canonical' | 'custom';
  readonly design: unknown;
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

/** The design a battle would load for a unit that has no stored copy. */
async function readUnboundDesign(
  unit: IRosterUnitProjection,
  family: UnitFamily,
): Promise<EditorDesign> {
  const { id } = parseUnitReference(unit.unitRef ?? '', family);
  if (unit.unitSource !== 'custom')
    return {
      unitSource: 'canonical',
      design: await getCanonicalUnitService().getById(id, {
        family,
        strict: true,
      }),
    };
  const saved = isSavedDesignVersion(unit.sourceVersion)
    ? await customUnitApiService.getVersion(id, unit.sourceVersion)
    : null;
  return { unitSource: 'custom', design: saved?.data ?? null };
}

async function mapDesign(
  unit: IRosterUnitProjection,
  bound: EditorDesign,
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

/** Read and map the unit's own design, or say why the editor cannot open it. */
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

  if (result.kind === 'refused') return refused(result.message);
  try {
    const design =
      result.kind === 'bound' ? result : await readUnboundDesign(unit, family);
    return await mapDesign(unit, design, family, params);
  } catch (error) {
    return refused(
      `The design for ${unit.unitName} could not be opened: ${errorMessage(error)}`,
    );
  }
}
