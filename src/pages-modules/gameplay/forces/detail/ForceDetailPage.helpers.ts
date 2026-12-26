import type { UnitInfo } from '@/components/force';
import type { IForce, IForceValidation } from '@/types/force';

import { getFamilyForUnitType } from '@/services/units/unitLoaderService/definitionTypes';
import { type IPilot } from '@/types/pilot';
import {
  formatUnitReference,
  isUnitFamily,
  parseUnitReference,
  type IUnitIndexEntry,
  type UnitFamily,
} from '@/types/unit/UnitIndex';
import {
  normalizeUnitReferenceSafe,
  toKnownNonNegativeStat,
} from '@/types/unit/UnitReference';
import { mapTechBase, mapWeightClass } from '@/utils/unit/unitClassNames';

export type UnitMapEntry = { name: string; bv?: number; tonnage: number };

function resolveUnitReference(unit: IUnitIndexEntry): {
  readonly reference: string;
  readonly family?: UnitFamily;
} {
  let explicitFamily: UnitFamily | undefined;
  if (unit.family !== undefined) {
    if (!isUnitFamily(unit.family)) {
      throw new Error(
        `Invalid unit family for "${unit.id}": ${String(unit.family)}`,
      );
    }
    explicitFamily = unit.family;
  }

  const unitTypeFamily =
    explicitFamily === undefined &&
    typeof unit.unitType === 'string' &&
    unit.unitType.trim().length > 0
      ? getFamilyForUnitType(unit.unitType)
      : undefined;

  const parsed = parseUnitReference(unit.id, explicitFamily ?? unitTypeFamily);
  const family =
    parsed.family && parsed.family !== 'battlemechs'
      ? parsed.family
      : undefined;
  return {
    reference: formatUnitReference(parsed.id, family),
    ...(family ? { family } : {}),
  };
}

function resolveOptionalBV(
  bv: number | undefined,
  unitRef: string,
): number | undefined {
  if (bv === undefined) {
    return undefined;
  }
  const validBV = toKnownNonNegativeStat(bv);
  if (validBV === null) {
    throw new Error(`Invalid BV for unit ${unitRef}: ${String(bv)}`);
  }
  return validBV;
}

interface ForceDetailRefreshDeps {
  /** A saved change is in the store already; after any other, load the list. */
  readonly saved: boolean;
  readonly forceId: string | null;
  readonly loadForces: () => Promise<void>;
  readonly getForce: (id: string) => IForce | undefined;
  readonly validateForce: (id: string) => Promise<IForceValidation | null>;
  readonly setForce: (force: IForce | null) => void;
  readonly setValidation: (validation: IForceValidation | null) => void;
}

export function buildPilotMap(pilots: readonly IPilot[]): Map<string, IPilot> {
  const map = new Map<string, IPilot>();
  for (const pilot of pilots) {
    map.set(pilot.id, pilot);
  }
  return map;
}

export function buildUnitMap(
  allUnits: readonly IUnitIndexEntry[],
): Map<string, UnitMapEntry> {
  const map = new Map<string, UnitMapEntry>();
  for (const unit of allUnits) {
    const { reference } = resolveUnitReference(unit);
    const bv = resolveOptionalBV(unit.bv, reference);
    map.set(reference, {
      name: unit.name,
      ...(bv !== undefined ? { bv } : {}),
      tonnage: unit.tonnage,
    });
  }
  return map;
}

type BattleValues = Readonly<Record<string, number>>;

async function readBattleValues(
  family: UnitFamily | 'all',
  name?: string,
): Promise<BattleValues> {
  const search = name ? `&search=${encodeURIComponent(name)}` : '';
  const response = await fetch(
    `/api/catalog?family=${family}&bvOnly=true${search}`,
  );
  const body = (await response.json()) as {
    success?: boolean;
    data?: Record<string, number>;
  };
  if (!response.ok || !body.success || !body.data) {
    throw new Error(`Battle Values request failed (${response.status})`);
  }
  return body.data;
}

/** The Battle Value of every catalog unit, as the unit database shows it. */
export const fetchBattleValues = (): Promise<BattleValues> =>
  readBattleValues('all');

/**
 * The Battle Values of these units alone. The answer to a name can hold other
 * units; one that cannot be read is left out.
 */
export async function fetchBattleValuesOf(
  units: ReadonlyMap<string, { readonly name: string }>,
): Promise<BattleValues> {
  const values: Record<string, number> = {};
  await Promise.all(
    Array.from(units, async ([reference, { name }]) => {
      const { family = 'battlemechs' } = parseUnitReference(reference);
      const found = await readBattleValues(family, name).catch(() => null);
      const bv = found?.[reference];
      if (bv !== undefined) values[reference] = bv;
    }),
  );
  return values;
}

/** The units with the Battle Values by reference; a value of their own stays. */
export function withBattleValues(
  units: readonly IUnitIndexEntry[],
  values: Readonly<Record<string, number>>,
): IUnitIndexEntry[] {
  return units.map((unit) => {
    const bv = unit.bv ?? values[resolveUnitReference(unit).reference];
    return bv === undefined ? unit : { ...unit, bv };
  });
}

export function getAssignedPilotIds(force: IForce | null): string[] {
  if (!force) return [];
  return force.assignments
    .filter((assignment) => assignment.pilotId)
    .map((assignment) => assignment.pilotId as string);
}

export function getAssignedUnitIds(force: IForce | null): string[] {
  if (!force) return [];
  const assignedIds: string[] = [];
  for (const assignment of force.assignments) {
    if (!assignment.unitId) {
      continue;
    }
    const canonicalRef = normalizeUnitReferenceSafe(assignment.unitId);
    if (canonicalRef !== null) {
      assignedIds.push(canonicalRef);
    }
  }
  return assignedIds;
}

export function buildAvailableUnits(
  allUnits: readonly IUnitIndexEntry[],
): UnitInfo[] {
  return allUnits.map((unit) => {
    const { reference, family } = resolveUnitReference(unit);
    const bv = resolveOptionalBV(unit.bv, reference);
    return {
      id: reference,
      ...(family ? { family } : {}),
      ...(unit.unitType ? { unitType: unit.unitType } : {}),
      name: unit.name,
      chassis: unit.chassis,
      ...(unit.clanName ? { clanName: unit.clanName } : {}),
      model: unit.variant,
      tonnage: unit.tonnage,
      ...(bv !== undefined ? { bv } : {}),
      techBase: mapTechBase(unit),
      weightClass: mapWeightClass(unit.weightClass),
    };
  });
}

export async function refreshForceDetail({
  saved,
  forceId,
  loadForces,
  getForce,
  validateForce,
  setForce,
  setValidation,
}: ForceDetailRefreshDeps): Promise<void> {
  if (!forceId) return;
  if (!saved) await loadForces();
  setForce(getForce(forceId) ?? null);
  setValidation(await validateForce(forceId));
}

export async function deleteForceAndNavigate(params: {
  readonly forceId: string | null;
  readonly deleteForce: (id: string) => Promise<boolean>;
  readonly setIsDeleting: (isDeleting: boolean) => void;
  readonly setIsDeleteModalOpen: (isOpen: boolean) => void;
  readonly showToast: (toast: {
    message: string;
    variant: 'success' | 'error';
  }) => void;
  readonly navigateToForces: () => void;
}): Promise<void> {
  const {
    forceId,
    deleteForce,
    setIsDeleting,
    setIsDeleteModalOpen,
    showToast,
    navigateToForces,
  } = params;
  if (!forceId) return;

  setIsDeleting(true);
  const success = await deleteForce(forceId);
  setIsDeleting(false);

  if (success) {
    showToast({ message: 'Force deleted successfully', variant: 'success' });
    navigateToForces();
  } else {
    showToast({ message: 'Failed to delete force', variant: 'error' });
  }
  setIsDeleteModalOpen(false);
}

export async function saveForceDetails(params: {
  readonly forceId: string | null;
  readonly updates: {
    name: string;
    description?: string;
    affiliation?: string;
  };
  readonly updateForce: (
    id: string,
    updates: { name: string; description?: string; affiliation?: string },
  ) => Promise<boolean>;
  readonly getForce: (id: string) => IForce | undefined;
  readonly setForce: (force: IForce | null) => void;
  readonly setIsSaving: (isSaving: boolean) => void;
  readonly setIsEditModalOpen: (isOpen: boolean) => void;
  readonly showToast: (toast: {
    message: string;
    variant: 'success' | 'error';
  }) => void;
}): Promise<void> {
  const {
    forceId,
    updates,
    updateForce,
    getForce,
    setForce,
    setIsSaving,
    setIsEditModalOpen,
    showToast,
  } = params;
  if (!forceId) return;

  setIsSaving(true);
  const success = await updateForce(forceId, updates);
  setIsSaving(false);

  if (success) {
    showToast({ message: 'Force details updated', variant: 'success' });
    setIsEditModalOpen(false);
    setForce(getForce(forceId) ?? null);
  } else {
    showToast({ message: 'Failed to update force', variant: 'error' });
  }
}

export async function handleAssignmentResult(
  action: () => Promise<boolean>,
  refresh: (saved: boolean) => Promise<void>,
  showToast: (toast: { message: string; variant: 'success' | 'error' }) => void,
  messages: { success: string; error: string },
): Promise<void> {
  const success = await action();
  await refresh(success);
  showToast({
    message: success ? messages.success : messages.error,
    variant: success ? 'success' : 'error',
  });
}
