import type { IUnitContract } from '@/types/contracts';
import type { IVehicleAllowanceSourceContext } from '@/types/unit/VehicleInterfaces';

export type { IVehicleAllowanceSourceContext } from '@/types/unit/VehicleInterfaces';

type AllowanceTag = keyof Pick<
  IUnitContract,
  | 'baseChassisTurretWeight'
  | 'baseChassisTurret2Weight'
  | 'baseChassisSponsonPintleWeight'
  | 'baseChassisFireConWeight'
>;
export const SECONDARY_TURRET_ALLOWANCE_TAG: AllowanceTag =
  'baseChassisTurret2Weight';

/** One owner for base-chassis source/store renames and native applicability. */
export function mapVehicleTurretContext(
  isOmni: boolean | undefined,
  isVTOL: boolean,
  readAllowance: (tag: AllowanceTag) => number | undefined,
  isSupportVehicle = false,
): IVehicleAllowanceSourceContext & { readonly isOmni: boolean } {
  const baseChassisFireConWeight = isSupportVehicle
    ? readAllowance('baseChassisFireConWeight')
    : undefined;
  return {
    isOmni: isOmni ?? false,
    baseChassisSponsonPintleWeight: readAllowance(
      'baseChassisSponsonPintleWeight',
    ),
    baseChassisTurretWeight: readAllowance('baseChassisTurretWeight'),
    baseChassisSecondaryTurretWeight: isVTOL
      ? undefined
      : readAllowance(SECONDARY_TURRET_ALLOWANCE_TAG),
    ...(baseChassisFireConWeight === undefined
      ? {}
      : { baseChassisFireConWeight }),
  };
}

/** Inverse mapping for the normalized custom-library contract. */
export function serializeVehicleTurretContext(
  context: IVehicleAllowanceSourceContext,
  isSupportVehicle = false,
): Pick<IUnitContract, 'isOmni' | AllowanceTag> {
  return {
    isOmni: context.isOmni,
    baseChassisSponsonPintleWeight: context.baseChassisSponsonPintleWeight,
    baseChassisTurretWeight: context.baseChassisTurretWeight,
    [SECONDARY_TURRET_ALLOWANCE_TAG]: context.baseChassisSecondaryTurretWeight,
    ...(isSupportVehicle && context.baseChassisFireConWeight !== undefined
      ? { baseChassisFireConWeight: context.baseChassisFireConWeight }
      : {}),
  };
}
