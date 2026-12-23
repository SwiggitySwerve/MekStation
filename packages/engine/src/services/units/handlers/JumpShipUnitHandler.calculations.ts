import type { IJumpShip } from './JumpShipUnitHandler.types';

import { pushTonnageRangeErrors } from './unitHandlerShared';

export function validateJumpShip(unit: IJumpShip): {
  errors: string[];
  warnings: string[];
  infos: string[];
} {
  const errors: string[] = [];
  const warnings: string[] = [];
  const infos: string[] = [];

  pushTonnageRangeErrors(errors, unit.tonnage, {
    label: 'JumpShip',
    min: 50000,
    max: 500000,
    minText: '50,000',
    maxText: '500,000',
  });

  if (!unit.kfDrive.hasDriveCore) {
    errors.push('JumpShip must have a K-F drive core');
  }

  if (unit.dockingCollars < 1) {
    warnings.push('JumpShip has no docking collars');
  }

  if (unit.crewConfiguration.crew < 1) {
    warnings.push('JumpShip has no crew assigned');
  }

  if (unit.kfDrive.hasLithiumFusion) {
    infos.push('JumpShip has Lithium-Fusion batteries for rapid recharge');
  }

  return { errors, warnings, infos };
}

export function calculateJumpShipBV(unit: IJumpShip): number {
  let bv = 0;

  bv += unit.totalArmorPoints * 2;
  bv += unit.structuralIntegrity * 30;
  bv += unit.kfDrive.rating * 100;
  bv += unit.dockingCollars * 50;

  return Math.round(bv);
}
