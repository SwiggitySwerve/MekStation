import type { IUnitContract } from '@/types/contracts';
import type { IUnitDefinitionReference } from '@/types/unit/UnitDefinition';

import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  isLookUpOnlyFamily,
  UNIT_FAMILIES,
  type UnitFamily,
} from '@/types/unit/UnitIndex';
export type {
  UnitSource,
  IUnitDefinitionReference,
} from '@/types/unit/UnitDefinition';

/** Catalog admission and editor capability, keyed by the shared family registry. */
export const UNIT_DEFINITION_FAMILIES = {
  battlemechs: {
    unitTypes: [
      UnitType.BATTLEMECH,
      UnitType.OMNIMECH,
      UnitType.INDUSTRIALMECH,
    ],
    store: 'battlemech',
  },
  vehicles: {
    unitTypes: [
      UnitType.VEHICLE,
      UnitType.VTOL,
      UnitType.SUPPORT_VEHICLE,
      'SupportVehicle',
    ],
    store: 'vehicle',
  },
  aerospace: {
    unitTypes: [
      UnitType.AEROSPACE,
      UnitType.CONVENTIONAL_FIGHTER,
      UnitType.SMALL_CRAFT,
      'ConventionalFighter',
      'SmallCraft',
    ],
    store: 'aerospace',
  },
  capital: {
    unitTypes: [
      UnitType.DROPSHIP,
      UnitType.JUMPSHIP,
      UnitType.WARSHIP,
      UnitType.SPACE_STATION,
    ],
    store: 'capital',
  },
  battlearmor: {
    unitTypes: [UnitType.BATTLE_ARMOR, 'BattleArmor', 'BATTLEARMOR'],
    store: 'battlearmor',
  },
  infantry: { unitTypes: [UnitType.INFANTRY], store: 'infantry' },
  protomechs: { unitTypes: [UnitType.PROTOMECH], store: 'protomech' },
  gunemplacements: { unitTypes: [UnitType.GUN_EMPLACEMENT], store: null },
  buildings: { unitTypes: [UnitType.BUILDING], store: null },
  handheld: { unitTypes: [UnitType.HANDHELD_WEAPON], store: null },
} as const satisfies Record<
  UnitFamily,
  {
    readonly unitTypes: readonly IUnitContract['unitType'][];
    readonly store:
      | 'battlemech'
      | 'vehicle'
      | 'aerospace'
      | 'capital'
      | 'protomech'
      | 'battlearmor'
      | 'infantry'
      | null;
  }
>;

export type UnitEditorStore = NonNullable<
  (typeof UNIT_DEFINITION_FAMILIES)[UnitFamily]['store']
>;

export function getFamilyForUnitType(unitType: string): UnitFamily | undefined {
  return UNIT_FAMILIES.find((family) => {
    const types: readonly string[] = UNIT_DEFINITION_FAMILIES[family].unitTypes;
    return types.includes(unitType);
  });
}

/** The editor store that owns a unit type, read from the family table. */
export function getStoreForUnitType(unitType: string): UnitEditorStore | null {
  const family = getFamilyForUnitType(unitType);
  return family ? UNIT_DEFINITION_FAMILIES[family].store : null;
}

type FamilyUnitType<F extends UnitFamily> =
  `${(typeof UNIT_DEFINITION_FAMILIES)[F]['unitTypes'][number]}`;

/** Narrow each contract branch without making optional non-mech fields required. */
export type UnitDefinitionForFamily<
  F extends UnitFamily,
  D = IUnitContract,
> = D extends IUnitContract
  ? Extract<D['unitType'], FamilyUnitType<F>> extends never
    ? never
    : D & { unitType: Extract<D['unitType'], FamilyUnitType<F>> }
  : never;

export function isDefinitionForFamily<F extends UnitFamily>(
  family: F,
  definition: IUnitContract,
): definition is UnitDefinitionForFamily<F> {
  const types: readonly string[] = UNIT_DEFINITION_FAMILIES[family].unitTypes;
  return types.includes(definition.unitType);
}

/** True for a definition that no player may save, by its family or unit type. */
export function isLookUpOnlyDefinition(definition: unknown): boolean {
  if (!definition || typeof definition !== 'object') return false;
  const { family, unitType } = definition as {
    family?: unknown;
    unitType?: unknown;
  };
  return (
    UNIT_FAMILIES.some(
      (known) => known === family && isLookUpOnlyFamily(known),
    ) ||
    (typeof unitType === 'string' &&
      isLookUpOnlyFamily(getFamilyForUnitType(unitType)))
  );
}

/** Capital definitions may be imported and viewed, but never construction-edited. */
export function isReadOnlyUnitDefinition(definition: unknown): boolean {
  if (!definition || typeof definition !== 'object') return false;
  const { family, unitType } = definition as {
    family?: unknown;
    unitType?: unknown;
  };
  const capitalTypes: readonly string[] =
    UNIT_DEFINITION_FAMILIES.capital.unitTypes;
  return (
    family === 'capital' ||
    (typeof unitType === 'string' && capitalTypes.includes(unitType))
  );
}

export interface IUnitDefinitionReader {
  read(reference: IUnitDefinitionReference): Promise<unknown | null>;
}

export type UnitDefinitionLoadErrorCode =
  | 'unknown-family'
  | 'family-not-found'
  | 'not-found'
  | 'read-failed'
  | 'invalid-definition';

export type UnitDefinitionLoadResult =
  | {
      readonly success: true;
      readonly definition: IUnitContract;
      readonly family?: UnitFamily;
      readonly reference: IUnitDefinitionReference;
    }
  | {
      readonly success: false;
      readonly reference: IUnitDefinitionReference;
      readonly code: UnitDefinitionLoadErrorCode;
      readonly error: string;
      readonly issues?: ReadonlyArray<{
        readonly path: string;
        readonly message: string;
      }>;
    };

export type FamilyUnitDefinitionLoadResult<F extends UnitFamily> =
  | (Extract<UnitDefinitionLoadResult, { success: true }> & {
      readonly family: F;
      readonly definition: UnitDefinitionForFamily<F>;
    })
  | Extract<UnitDefinitionLoadResult, { success: false }>;
