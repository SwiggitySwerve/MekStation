import type { IComponentDamageState } from '@/types/gameplay';

import { hasPlaytest3Rule } from './optionalRuleKeys';

export type RepresentedGyroType = string | undefined;

interface IGyroRuleOptions {
  readonly optionalRules?: readonly string[];
}

function normalizedGyroType(gyroType: RepresentedGyroType): string {
  return gyroType?.toLowerCase().replace(/[^a-z0-9]+/g, '') ?? '';
}

export function isHeavyDutyGyro(gyroType: RepresentedGyroType): boolean {
  const normalized = normalizedGyroType(gyroType);
  return normalized === 'heavyduty' || normalized === 'heavydutygyro';
}

function gyroDestroyedHitThreshold(
  gyroType: RepresentedGyroType,
  options: IGyroRuleOptions = {},
): number {
  return isHeavyDutyGyro(gyroType)
    ? hasPlaytest3Rule(options.optionalRules)
      ? 4
      : 3
    : 2;
}

export function isGyroDestroyedForType(
  componentDamage: IComponentDamageState,
  gyroType?: RepresentedGyroType,
  options: IGyroRuleOptions = {},
): boolean {
  return (
    componentDamage.gyroHits >= gyroDestroyedHitThreshold(gyroType, options)
  );
}

export function gyroPsrModifierForType(
  componentDamage: IComponentDamageState,
  gyroType?: RepresentedGyroType,
  options: IGyroRuleOptions = {},
): number {
  if (!isHeavyDutyGyro(gyroType)) {
    return componentDamage.gyroHits * 3;
  }

  if (componentDamage.gyroHits <= 0) return 0;
  if (hasPlaytest3Rule(options.optionalRules)) {
    return Math.min(componentDamage.gyroHits, 3);
  }
  return componentDamage.gyroHits === 1 ? 1 : 3;
}

export function gyroPsrModifierName(gyroType?: RepresentedGyroType): string {
  return isHeavyDutyGyro(gyroType) ? 'Heavy-duty gyro damage' : 'Gyro damage';
}
