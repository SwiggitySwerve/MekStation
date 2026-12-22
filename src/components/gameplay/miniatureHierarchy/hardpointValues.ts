/**
 * Value guards shared by every hardpoint table check.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { MechPartMaterial } from '@/components/gameplay/tabletop/mechKitParts';

import { frameErrors, type FrameVec3, type IFrame } from './frames';

export const MATERIAL_VALUES: ReadonlySet<string> = new Set(
  Object.values(MechPartMaterial),
);

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isVec3Shape(value: unknown): value is FrameVec3 {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((n) => typeof n === 'number')
  );
}

export function isFiniteVec3(value: unknown): value is FrameVec3 {
  return isVec3Shape(value) && value.every(Number.isFinite);
}

export function isPositiveFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

export function isFrameShape(value: unknown): value is IFrame {
  return (
    isRecord(value) &&
    isVec3Shape(value.origin) &&
    isVec3Shape(value.forward) &&
    isVec3Shape(value.up) &&
    typeof value.scale === 'number'
  );
}

export function validateFrame(
  value: unknown,
  where: string,
  errors: string[],
): void {
  if (!isFrameShape(value)) {
    errors.push(
      isRecord(value)
        ? `${where}: malformed frame`
        : `${where}: frame must be an object`,
    );
    return;
  }
  for (const err of frameErrors(value)) {
    errors.push(`${where}: ${err}`);
  }
}
