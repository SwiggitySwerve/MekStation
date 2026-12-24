/**
 * WarShip Unit Handler - Calculations
 */

import type { IWarShip } from '@/types/unit/CapitalShipInterfaces';

import { pushSafeThrustAndStructureErrors } from './unitHandlerShared';

export function validateWarShip(unit: IWarShip): {
  errors: string[];
  warnings: string[];
  infos: string[];
} {
  const errors: string[] = [];
  const warnings: string[] = [];
  const infos: string[] = [];

  if (unit.tonnage > 2500000) {
    errors.push('WarShip tonnage cannot exceed 2,500,000 tons');
  }

  if (!unit.kfDriveType) {
    errors.push('WarShip must have K-F Drive');
  }

  pushSafeThrustAndStructureErrors(
    errors,
    unit,
    'WarShip must have at least 1 safe thrust',
    'WarShip must have at least 1 SI',
  );

  return { errors, warnings, infos };
}
