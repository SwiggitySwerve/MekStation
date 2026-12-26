/**
 * A single low row of cab lasers on the same primary seat as a replacement.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { MechPartMaterial } from '@/components/gameplay/tabletop/mechKitParts';

import type { IWeaponLayout } from './weaponLayouts';

import { IDENTITY_FRAME, type FrameVec3 } from './frames';
import { isFiniteVec3, isRecord } from './hardpointGeometry';

export const CAB_LASER = 'laser.er.s2';
export const CAB_MAX_SHIFT = 1.25;
export const CAB_MAX_DEPTH_CHANGE = 0.25;

/** The plate center follows the measured armor. Three equal bays give each
 * housing a little clearance at 3/8 scale (one quarter larger than the
 * ordinary three-way split). The rear 0.15 of each heel enters the plate. */
export function cabLaserLayout(
  x: number,
  y: number,
): Required<Omit<IWeaponLayout, 'bank'>> {
  const pitch = 4 / 3;
  return {
    support: {
      center: [x, y, 0],
      size: [3 * pitch, 1.5, pitch],
      material: MechPartMaterial.Frame,
      edge: 0.075,
      round: 0.08,
    },
    slots: [-1, 0, 1].map((i) => ({
      style: CAB_LASER,
      frame: {
        ...IDENTITY_FRAME,
        origin: [x + i * pitch, y + 0.6, 0] as const,
        scale: 3 / 8,
      },
    })),
  };
}

function same(value: unknown, expected: FrameVec3): boolean {
  return isFiniteVec3(value) && expected.every((v, i) => value[i] === v);
}

/** Only the measured center can vary. Reconstruct the complete bracket
 * so malformed slot frames, substitutions and loose supports fail closed. */
export function isCabLaserLayout(layouts: unknown, heel: number): boolean {
  if (!Array.isArray(layouts) || layouts.length !== 1) return false;
  const [layout] = layouts;
  if (!isRecord(layout) || !Array.isArray(layout.slots)) return false;
  const { support, slots } = layout;
  if (!isRecord(support) || !isFiniteVec3(support.center)) return false;
  const [x, y, z] = support.center;
  if (
    x < 0 ||
    x > CAB_MAX_SHIFT ||
    z !== 0 ||
    Math.abs(y - heel) > CAB_MAX_DEPTH_CHANGE
  )
    return false;
  const expected = cabLaserLayout(x, y);
  return (
    same(support.size, expected.support.size) &&
    support.material === expected.support.material &&
    support.edge === expected.support.edge &&
    support.round === expected.support.round &&
    slots.length === expected.slots.length &&
    expected.slots.every(({ style, frame }, i) => {
      const slot = slots[i];
      return (
        isRecord(slot) &&
        slot.style === style &&
        slot.plate === undefined &&
        isRecord(slot.frame) &&
        slot.frame.scale === frame.scale &&
        same(slot.frame.origin, frame.origin) &&
        same(slot.frame.forward, frame.forward) &&
        same(slot.frame.up, frame.up)
      );
    })
  );
}
