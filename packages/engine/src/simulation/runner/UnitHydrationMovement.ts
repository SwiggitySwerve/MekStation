import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import { getPartialWingJumpWeightClassBonus } from '@/utils/construction/mechMovement';
import { deriveEdgePointCountFromPilotAbilities } from '@/utils/gameplay/spaModifiers';

import type {
  HeatSinkKind,
  IHydratedClawState,
  IHydratedTalonState,
} from './UnitHydrationTypes';

import {
  criticalSlotsFromFullUnit,
  equipmentSignalsFromFullUnit,
} from './UnitHydrationEquipment';
import { runnerCriticalLocationFromCatalogLocation } from './UnitHydrationLocations';
import {
  normalizeCriticalSlotText,
  normalizeEquipmentSignalKey,
  normalizedWithoutTechPrefix,
} from './UnitHydrationText';

interface IFullUnitHeatSinks {
  readonly count?: number;
  readonly type?: string;
}

function toHeatSinkKind(type: unknown): HeatSinkKind {
  if (typeof type !== 'string') return 'single';
  return type.toUpperCase().includes('DOUBLE') ? 'double' : 'single';
}

export function hydrateHeatSinksFromFullUnit(
  fullUnit: IFullUnit,
  defaultCount = 10,
): {
  readonly count: number;
  readonly kind: HeatSinkKind;
} {
  const heatSinks = (fullUnit as { heatSinks?: IFullUnitHeatSinks }).heatSinks;
  const count =
    typeof heatSinks?.count === 'number' && Number.isFinite(heatSinks.count)
      ? heatSinks.count
      : defaultCount;
  return {
    count,
    kind: toHeatSinkKind(heatSinks?.type),
  };
}

export function hydratePilotAbilitiesFromFullUnit(
  fullUnit: IFullUnit,
): readonly string[] | undefined {
  const abilities = (fullUnit as { readonly abilities?: unknown }).abilities;
  if (!Array.isArray(abilities)) return undefined;

  const normalized = abilities.filter((ability): ability is string => {
    return typeof ability === 'string';
  });
  return normalized.length > 0 ? normalized : undefined;
}

function numericEdgePointValue(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : undefined;
}

export function hydrateEdgePointsFromFullUnit(
  fullUnit: IFullUnit,
): number | undefined {
  const abilities = hydratePilotAbilitiesFromFullUnit(fullUnit) ?? [];
  const explicitEdgePoints =
    numericEdgePointValue(
      (fullUnit as { readonly edgePointsRemaining?: unknown })
        .edgePointsRemaining,
    ) ??
    numericEdgePointValue(
      (fullUnit as { readonly edgePoints?: unknown }).edgePoints,
    );

  return deriveEdgePointCountFromPilotAbilities(abilities, explicitEdgePoints);
}

/** The names of standard myomer (MegaMek 48fcb2f64 MiscType.java:10038-10042);
 * industrial myomer is its own item (MiscType.java:10073-10076). */
const TSM_KEYS = ['tsm', 'triplestrengthmyomer'];
const INDUSTRIAL_TSM_KEYS = ['industrialtsm', 'industrialtriplestrengthmyomer'];

function hasMountedItem(fullUnit: IFullUnit, keys: readonly string[]): boolean {
  const isItem = (id: string) =>
    keys.includes(normalizedWithoutTechPrefix(normalizeEquipmentSignalKey(id)));
  return (
    movementEnhancementsContainSignal(fullUnit, isItem) ||
    equipmentSignalsFromFullUnit(fullUnit).some(({ id }) => isItem(id))
  );
}

export function hydrateHasTSMFromFullUnit(fullUnit: IFullUnit): boolean {
  const movement = (fullUnit as { movement?: { hasTSM?: boolean } }).movement;
  return movement?.hasTSM === true || hasMountedItem(fullUnit, TSM_KEYS);
}

export function hydrateHasIndustrialTSMFromFullUnit(
  fullUnit: IFullUnit,
): boolean {
  return hasMountedItem(fullUnit, INDUSTRIAL_TSM_KEYS);
}

function movementEnhancementsContainSignal(
  fullUnit: IFullUnit,
  predicate: (id: string) => boolean,
): boolean {
  const movement = (
    fullUnit as {
      movement?: { enhancements?: readonly unknown[] };
    }
  ).movement;

  return (
    movement?.enhancements?.some(
      (enhancement) =>
        typeof enhancement === 'string' && predicate(enhancement),
    ) ?? false
  );
}

function isMASCSignal(id: string): boolean {
  return normalizeEquipmentSignalKey(id).includes('masc');
}

function isSuperchargerSignal(id: string): boolean {
  return normalizeEquipmentSignalKey(id).includes('supercharger');
}

export function hydrateHasMASCFromFullUnit(fullUnit: IFullUnit): boolean {
  const movement = (
    fullUnit as {
      movement?: { hasMASC?: boolean };
    }
  ).movement;
  if (movement?.hasMASC === true) return true;

  return (
    movementEnhancementsContainSignal(fullUnit, isMASCSignal) ||
    equipmentSignalsFromFullUnit(fullUnit).some((signal) =>
      isMASCSignal(signal.id),
    )
  );
}

export function hydrateHasSuperchargerFromFullUnit(
  fullUnit: IFullUnit,
): boolean {
  const movement = (
    fullUnit as {
      movement?: { hasSupercharger?: boolean };
    }
  ).movement;
  if (movement?.hasSupercharger === true) return true;

  return (
    movementEnhancementsContainSignal(fullUnit, isSuperchargerSignal) ||
    equipmentSignalsFromFullUnit(fullUnit).some((signal) =>
      isSuperchargerSignal(signal.id),
    )
  );
}

function isTargetingComputerSignal(id: string): boolean {
  const normalized = normalizeEquipmentSignalKey(id);
  const withoutTechPrefix = normalizedWithoutTechPrefix(normalized);
  return (
    normalized === 'targetingcomputer' ||
    normalized === 'targetingcomputeris' ||
    normalized === 'targetingcomputerclan' ||
    withoutTechPrefix === 'targetingcomputer'
  );
}

export function hydrateTargetingComputerEquipmentFromFullUnit(
  fullUnit: IFullUnit,
): boolean {
  return equipmentSignalsFromFullUnit(fullUnit).some((signal) =>
    isTargetingComputerSignal(signal.id),
  );
}

function isBattleMechPartialWingHost(fullUnit: IFullUnit): boolean {
  const unitType = (fullUnit as { unitType?: unknown }).unitType;
  if (typeof unitType !== 'string') return false;

  const normalized = normalizeCriticalSlotText(unitType);
  return (
    normalized === 'battlemech' ||
    normalized === 'omnimech' ||
    normalized === 'industrialmech'
  );
}

function isPartialWingSignal(id: string): boolean {
  const normalized = normalizeEquipmentSignalKey(id);
  return (
    normalized === 'partialwing' ||
    normalized === 'ispartialwing' ||
    normalized === 'clpartialwing'
  );
}

export function hydratePartialWingJumpBonusFromFullUnit(
  fullUnit: IFullUnit,
): number | undefined {
  if (!isBattleMechPartialWingHost(fullUnit)) return undefined;

  const hasPartialWing =
    movementEnhancementsContainSignal(fullUnit, isPartialWingSignal) ||
    equipmentSignalsFromFullUnit(fullUnit).some((signal) =>
      isPartialWingSignal(signal.id),
    );
  if (!hasPartialWing) return undefined;

  const tonnage = fullUnit.tonnage;
  if (typeof tonnage !== 'number' || !Number.isFinite(tonnage)) {
    return undefined;
  }

  return getPartialWingJumpWeightClassBonus(tonnage);
}

export function hydrateHasStealthArmorFromFullUnit(
  fullUnit: IFullUnit,
): boolean {
  const armorType = (fullUnit as { armor?: { type?: unknown } }).armor?.type;
  if (
    typeof armorType === 'string' &&
    normalizeCriticalSlotText(armorType) === 'stealth'
  ) {
    return true;
  }

  return equipmentSignalsFromFullUnit(fullUnit).some((signal) => {
    const normalized = normalizeCriticalSlotText(signal.id);
    return (
      normalized === 'stealtharmor' ||
      normalized === 'isstealth' ||
      normalized.endsWith('stealtharmor')
    );
  });
}

/** The limbs with the item in a critical slot. A quad's front legs are its
 * arms (MegaMek 48fcb2f64 QuadMek.java:66-70). */
function limbsWith(
  fullUnit: IFullUnit,
  isItem: (key: string) => boolean,
): ReadonlySet<string | undefined> {
  return new Set(
    Object.entries(criticalSlotsFromFullUnit(fullUnit))
      .filter(([, slots]) =>
        slots.some((slot) => slot && isItem(normalizeEquipmentSignalKey(slot))),
      )
      .map(([location]) => runnerCriticalLocationFromCatalogLocation(location)),
  );
}

export function hydrateTalonStateFromFullUnit(
  fullUnit: IFullUnit,
): IHydratedTalonState {
  const limbs = limbsWith(fullUnit, (key) => key.includes('talons'));
  return {
    leftLegHasTalons: limbs.has('left_leg'),
    rightLegHasTalons: limbs.has('right_leg'),
    leftArmHasTalons: limbs.has('left_arm'),
    rightArmHasTalons: limbs.has('right_arm'),
  };
}

export function hydrateClawStateFromFullUnit(
  fullUnit: IFullUnit,
): IHydratedClawState {
  const limbs = limbsWith(
    fullUnit,
    (key) => key === 'isclaw' || key === 'claw',
  );
  return {
    leftArmHasClaw: limbs.has('left_arm'),
    rightArmHasClaw: limbs.has('right_arm'),
  };
}

export function hydrateUnitQuirksFromFullUnit(
  fullUnit: IFullUnit,
): readonly string[] {
  const quirks = (fullUnit as { quirks?: readonly unknown[] }).quirks;
  return (
    quirks?.filter((quirk): quirk is string => typeof quirk === 'string') ?? []
  );
}
