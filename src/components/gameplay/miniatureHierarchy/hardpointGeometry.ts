/**
 * Geometry checks shared by section cuts, seat hardware and joint frames
 * at the hardpoint table boundary.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 */
import { MechPartMaterial } from '@/components/gameplay/tabletop/mechKitParts';

import { frameErrors, type FrameVec3, type IFrame } from './frames';

const MATERIAL_VALUES: ReadonlySet<string> = new Set(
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

function isPositiveFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

export function validateFrame(
  value: unknown,
  where: string,
  errors: string[],
): void {
  if (!isRecord(value)) {
    errors.push(`${where}: frame must be an object`);
    return;
  }
  if (
    !isVec3Shape(value.origin) ||
    !isVec3Shape(value.forward) ||
    !isVec3Shape(value.up) ||
    typeof value.scale !== 'number'
  ) {
    errors.push(`${where}: malformed frame`);
    return;
  }
  for (const err of frameErrors(value as unknown as IFrame)) {
    errors.push(`${where}: ${err}`);
  }
}

export function validateSeatGeometry(
  hp: Record<string, unknown>,
  where: string,
  errors: string[],
): void {
  if (hp.collarFront !== undefined && !Number.isFinite(hp.collarFront)) {
    errors.push(`${where}: collarFront must be finite`);
  }
  if (hp.saddle !== undefined) {
    const saddle = hp.saddle;
    if (
      !isRecord(saddle) ||
      !isFiniteVec3(saddle.center) ||
      saddle.center[0] === 0 ||
      !isFiniteVec3(saddle.size) ||
      !saddle.size.every(isPositiveFinite)
    ) {
      errors.push(
        `${where}: saddle requires a lateral offset, finite center and positive finite size`,
      );
    }
  }
  if (hp.podFace !== undefined) {
    const face = hp.podFace;
    if (
      !isRecord(face) ||
      !isPositiveFinite(face.width) ||
      !isPositiveFinite(face.height) ||
      typeof face.front !== 'number' ||
      !Number.isFinite(face.front)
    ) {
      errors.push(
        `${where}: podFace requires positive finite dimensions and a finite front`,
      );
    } else if (
      !isRecord(hp.emptyCover) ||
      !isPositiveFinite(hp.emptyCover.depth) ||
      hp.emptyCover.depth <= face.front
    ) {
      errors.push(
        `${where}: podFace needs backing that reaches behind the seat`,
      );
    }
  }
  if (hp.emptyCover !== undefined) {
    if (!isRecord(hp.emptyCover)) {
      errors.push(`${where}: emptyCover must be an object`);
    } else {
      if (
        !isPositiveFinite(hp.emptyCover.width) ||
        !isPositiveFinite(hp.emptyCover.height) ||
        !isPositiveFinite(hp.emptyCover.depth)
      ) {
        errors.push(
          `${where}: emptyCover width, height, and depth must be positive finite numbers`,
        );
      }
      if (
        hp.emptyCover.material !== undefined &&
        (typeof hp.emptyCover.material !== 'string' ||
          !MATERIAL_VALUES.has(hp.emptyCover.material))
      ) {
        errors.push(
          `${where}: invalid emptyCover material ${String(hp.emptyCover.material)}`,
        );
      }
    }
  }
}
