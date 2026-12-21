/**
 * Geometry checks shared by section cuts, seat hardware and joint frames
 * at the hardpoint table boundary.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { MechPartMaterial } from '@/components/gameplay/tabletop/mechKitParts';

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
import {
  applyFrame,
  frameErrors,
  IDENTITY_FRAME,
  type FrameVec3,
  type IFrame,
} from './frames';
import {
  isPodProfile,
  matchesBoreSlope,
  podBounds,
  podOffset,
} from './podProfile';
import { launcherPivot, layoutKey, MAX_LAUNCHER_DIP } from './weaponLayouts';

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

// Limit a crowded housing to a quarter reduction. A projecting rim must
// lie within a third of the smaller physical bore dimension.
export const MIN_HOUSING_SCALE = 0.75;
export const MAX_LIP_EXTENSION = 1 / 3;

/** The replacement center must stay within the measured socket. */
export function wristRadius(width: number, height: number): number {
  return Math.min(width, height) / 2;
}

function validGunStyles(styles: unknown): boolean {
  return (
    Array.isArray(styles) &&
    styles.length > 0 &&
    new Set(styles).size === styles.length &&
    Array.from(styles).every(
      (style) => isModuleStyle(style) && !isLauncherStyle(style),
    )
  );
}

function validBarrelAdjustment(
  fit: Record<string, unknown>,
  width: number,
  height: number,
  front: number,
) {
  const { rim, housingScale, housingStyles, sleeveWells } = fit;
  if (fit.socketRadius !== undefined) {
    return (
      isPositiveFinite(fit.socketRadius) &&
      Math.abs(fit.socketRadius * Math.SQRT2 - width) <= width * 1e-6 &&
      width === height &&
      fit.estimated === undefined &&
      sleeveWells === undefined &&
      rim === undefined &&
      housingScale === undefined &&
      housingStyles === undefined
    );
  }
  if (
    sleeveWells !== undefined &&
    (typeof sleeveWells !== 'number' ||
      !Number.isSafeInteger(sleeveWells) ||
      sleeveWells < 2 ||
      fit.estimated !== undefined)
  )
    return false;
  if (
    housingStyles !== undefined &&
    (housingScale === undefined || !validGunStyles(housingStyles))
  )
    return false;
  if (rim === undefined && housingScale === undefined) return true;
  if (fit.estimated !== undefined) return false;
  if (
    housingScale !== undefined &&
    (!isPositiveFinite(housingScale) ||
      housingScale < MIN_HOUSING_SCALE ||
      housingScale >= 1)
  )
    return false;
  if (rim === undefined) return true;
  return (
    isRecord(rim) &&
    isPositiveFinite(rim.front) &&
    Number.isFinite(Math.fround(rim.front)) &&
    rim.front > front &&
    rim.front <= front + Math.min(width, height) * MAX_LIP_EXTENSION &&
    validGunStyles(rim.styles)
  );
}

function isFrameShape(value: unknown): value is IFrame {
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

/** The anchor is the hull contact and can lie outside the lip. Allow two
 * spans of offset per axis and float32 roundoff in the measured span. */
function matchesSpan(lo: number, hi: number, span: number): boolean {
  return (
    Math.abs(hi - lo - span) <= span * 1e-6 &&
    Math.abs((lo + hi) / 2) <= 2 * span
  );
}

function profileFitsSeat(
  profile: unknown,
  anchor: unknown,
  width: number,
  height: number,
  front: number,
  back: number,
): boolean {
  if (!isPodProfile(profile) || !isRecord(anchor) || !isFrameShape(anchor.rest))
    return false;
  if (profile.boreSlope && !matchesBoreSlope(anchor.rest, profile.boreSlope))
    return false;
  const {
    left,
    right,
    bottom,
    top,
    height: measured,
  } = podBounds(profile.outline);
  if (!matchesSpan(left, right, width) || !matchesSpan(bottom, top, height))
    return false;
  if (
    (profile.shieldClearance !== undefined &&
      profile.shieldClearance >= front - back) ||
    (profile.maxSleeveDepth !== undefined &&
      profile.maxSleeveDepth >= front - back)
  )
    return false;

  const { wells, raisedStyle } = profile;
  const extension =
    wells?.reduce((max, well) => Math.max(max, well.extension ?? 0), 0) ?? 0;
  if (extension && !raisedStyle) return false;

  // Every point of the insert lies inside this box. The renderer stores
  // positions in float32 both before and after the affine seat transform.
  const extra = ((profile.bayHeight ?? measured) - measured) / 2;
  const heights = [bottom - extra, top + extra];
  if (profile.ramp) heights.push(profile.ramp.bend);
  for (const x of [left, right]) {
    for (const z of heights) {
      for (const y of [back, front + extension]) {
        const local: FrameVec3 = [
          Math.fround(x),
          Math.fround(y + podOffset(profile.ramp, z)),
          Math.fround(z),
        ];
        if (
          !local.every(Number.isFinite) ||
          !applyFrame(anchor.rest, local).every((v) =>
            Number.isFinite(Math.fround(v)),
          )
        )
          return false;
      }
    }
  }
  return true;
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

function validateLayouts(
  layouts: unknown,
  where: string,
  errors: string[],
  barrelFit?: unknown,
  shoulderHeel?: number,
) {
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
        !Number.isFinite(block.round))
    )
      errors.push(where + ': invalid carrier support');
  }
}

export function validateSeatGeometry(
  hp: Record<string, unknown>,
  where: string,
  errors: string[],
  shoulderHeel?: number,
): void {
  if (hp.collarFront !== undefined && !Number.isFinite(hp.collarFront)) {
    errors.push(`${where}: collarFront must be finite`);
  }
  if (hp.weaponLayouts !== undefined)
    validateLayouts(
      hp.weaponLayouts,
      where + ' weaponLayouts',
      errors,
      hp.barrelFit,
      shoulderHeel,
    );
  if (hp.barrelFit !== undefined) {
    const fit = hp.barrelFit;
    if (
      !isRecord(fit) ||
      !isPositiveFinite(fit.width) ||
      !isPositiveFinite(fit.height) ||
      !isPositiveFinite(fit.front) ||
      (fit.estimated !== undefined && fit.estimated !== true) ||
      [fit.width, fit.height, fit.front].some(
        (v) => !isPositiveFinite(Math.fround(v)),
      ) ||
      !validBarrelAdjustment(fit, fit.width, fit.height, fit.front) ||
      hp.podFace !== undefined ||
      hp.saddle !== undefined ||
      hp.emptyCover !== undefined
    ) {
      errors.push(
        `${where}: barrelFit needs positive finite dimensions and a dedicated seat`,
      );
    }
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
    } else if (
      face.profile !== undefined &&
      !profileFitsSeat(
        face.profile,
        hp.anchor,
        face.width,
        face.height,
        face.front,
        face.front - hp.emptyCover.depth,
      )
    ) {
      errors.push(`${where}: invalid launcher profile`);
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
