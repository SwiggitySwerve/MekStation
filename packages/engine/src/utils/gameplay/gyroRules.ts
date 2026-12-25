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

/**
 * What a gyro hit's own piloting roll takes, with that hit already counted in
 * `componentDamage`; undefined when the hit asks for no roll. A heavy-duty
 * gyro's first hit asks for none, and playtest 3 asks for none before the hit
 * that destroys it (MegaMek 48fcb2f64 TWRulesPSR.java:191-222,
 * CoreRulesPSR.java:259-264).
 */
export function gyroHitPsrModifier(
  componentDamage: IComponentDamageState,
  gyroType?: RepresentedGyroType,
  options: IGyroRuleOptions = {},
): number | undefined {
  const { gyroHits } = componentDamage;
  if (!isHeavyDutyGyro(gyroType)) return gyroHits * 3;
  const quietHits = hasPlaytest3Rule(options.optionalRules) ? 3 : 1;
  return gyroHits > quietHits ? 3 : undefined;
}

export function gyroPsrModifierName(gyroType?: RepresentedGyroType): string {
  return isHeavyDutyGyro(gyroType) ? 'Heavy-duty gyro damage' : 'Gyro damage';
}
