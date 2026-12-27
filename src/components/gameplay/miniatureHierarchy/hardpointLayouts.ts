/**
 * Validation of a seat's reviewed weapon layouts.
 * @spec docs/miniature-weapon-mounts.md
 */

import {
  FACE_CHEEK_INSET,
  FACE_RIM,
  isLauncherStyle,
  launcherOpenings,
} from '../miniatureAssets/weapons/layout';
import {
  isModuleStyle,
  type ModuleStyle,
} from '../miniatureAssets/weapons/styles';
import { IDENTITY_FRAME, type FrameVec3 } from './frames';
import {
  MATERIAL_VALUES,
  isRecord,
  isFiniteVec3,
  isPositiveFinite,
  isFrameShape,
  validateFrame,
} from './hardpointValues';
import { launcherPivot, layoutKey, MAX_LAUNCHER_DIP } from './weaponLayouts';

/** The replacement center must stay within the measured socket. */
export function wristRadius(width: number, height: number): number {
  return Math.min(width, height) / 2;
}

/** A wrist adjustment translates one intact module below an overhanging
 * palm. Prepared brackets have their own authored slot geometry. */
function fitsWrist(layout: Record<string, unknown>, fit: unknown): boolean {
  if (
    !isRecord(fit) ||
    fit.estimated !== undefined ||
    fit.sleeveWells !== undefined ||
    !isPositiveFinite(fit.width) ||
    !isPositiveFinite(fit.height) ||
    layout.support !== undefined ||
    !Array.isArray(layout.slots) ||
    layout.slots.length !== 1
  )
    return false;
  const [slot] = layout.slots;
  if (!isRecord(slot) || slot.plate !== undefined || !isFrameShape(slot.frame))
    return false;
  const { origin, scale, up, forward } = slot.frame;
  return (
    scale === 1 &&
    up.every((v, i) => v === IDENTITY_FRAME.up[i]) &&
    forward.every((v, i) => v === IDENTITY_FRAME.forward[i]) &&
    origin[0] === 0 &&
    origin[1] === 0 &&
    origin[2] < 0 &&
    -origin[2] <= wristRadius(fit.width, fit.height)
  );
}

/** A bare shoulder may lower a single rack, never resize, translate or
 * turn an unrelated gun. The contact must be invariant under the pivot. */
function fitsRaisedArm(layout: Record<string, unknown>, heel: number): boolean {
  if (
    layout.support !== undefined ||
    !Array.isArray(layout.slots) ||
    layout.slots.length !== 1
  )
    return false;
  const [slot] = layout.slots;
  if (
    !isRecord(slot) ||
    !isLauncherStyle(slot.style) ||
    slot.plate !== undefined ||
    !isFrameShape(slot.frame)
  )
    return false;
  const { forward, up, origin, scale } = slot.frame;
  const grade = forward[2] / forward[1];
  const limit = Math.tan((MAX_LAUNCHER_DIP * Math.PI) / 180);
  if (!(grade < 0 && grade >= -limit - 1e-12)) return false;
  const pivot = launcherPivot(grade, heel);
  const same = (a: FrameVec3, b: FrameVec3) =>
    a.every((v, i) => Math.abs(v - b[i]) < 1e-10);
  return (
    scale === 1 &&
    same(forward, pivot.forward) &&
    same(up, pivot.up) &&
    same(origin, pivot.origin)
  );
}

export function validateLayouts(
  layouts: unknown,
  where: string,
  errors: string[],
  barrelFit?: unknown,
  shoulderHeel?: number,
): void {
  if (!Array.isArray(layouts) || !layouts.length) {
    errors.push(where + ': expected one or more approved layouts');
    return;
  }
  const seen = new Set<string>();
  for (const layout of layouts) {
    if (
      !isRecord(layout) ||
      !Array.isArray(layout.slots) ||
      !layout.slots.length
    ) {
      errors.push(where + ': expected weapon slots');
      continue;
    }
    if (barrelFit !== undefined && !fitsWrist(layout, barrelFit))
      errors.push(where + ': invalid measured wrist offset');
    if (shoulderHeel !== undefined && !fitsRaisedArm(layout, shoulderHeel))
      errors.push(where + ': invalid shoulder launcher pivot');
    const styles: ModuleStyle[] = [];
    for (const slot of layout.slots) {
      if (!isRecord(slot) || !isModuleStyle(slot.style)) {
        errors.push(where + ': unknown module');
        continue;
      }
      styles.push(slot.style);
      const { frame, plate } = slot;
      validateFrame(frame, where, errors);
      if (
        shoulderHeel === undefined &&
        isFrameShape(frame) &&
        Math.hypot(frame.forward[0], frame.forward[1] - 1, frame.forward[2]) >
          1e-9
      )
        errors.push(where + ': carrier must preserve the bore direction');
      if (
        plate !== undefined &&
        (!isLauncherStyle(slot.style) ||
          !isRecord(plate) ||
          !isPositiveFinite(plate.width) ||
          plate.width <= 2 * FACE_RIM ||
          !isPositiveFinite(plate.height) ||
          plate.height <= Math.max(2 * FACE_RIM, FACE_CHEEK_INSET) ||
          !Number.isFinite(plate.front) ||
          !isPositiveFinite(plate.columns) ||
          !Number.isInteger(plate.columns) ||
          plate.columns > launcherOpenings(slot.style))
      )
        errors.push(where + ': invalid launcher plate');
    }
    if (layout.bank !== undefined) {
      const origins = new Set(
        layout.slots.flatMap((slot) =>
          isRecord(slot) && isFrameShape(slot.frame)
            ? [slot.frame.origin.join()]
            : [],
        ),
      );
      if (
        layout.bank !== true ||
        layout.slots.length < 2 ||
        origins.size !== layout.slots.length ||
        !layout.support
      )
        errors.push(
          where +
            ': a bank needs a support and at least two distinct gun positions',
        );
    }
    const key = layoutKey(styles);
    if (seen.has(key)) errors.push(where + ': duplicate weapon combination');
    seen.add(key);
    const block = layout.support;
    if (
      block !== undefined &&
      (!isRecord(block) ||
        !isFiniteVec3(block.center) ||
        !isFiniteVec3(block.size) ||
        !block.size.every(isPositiveFinite) ||
        typeof block.material !== 'string' ||
        !MATERIAL_VALUES.has(block.material) ||
        !Number.isFinite(block.edge) ||
        // The corner arcs need a radius, or the block has no simple rim.
        !isPositiveFinite(block.round))
    )
      errors.push(where + ': invalid carrier support');
  }
}
