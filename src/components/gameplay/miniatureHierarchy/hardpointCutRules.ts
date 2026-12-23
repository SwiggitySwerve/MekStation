/**
 * Validation of a table's section cuts.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { MechPartGroup } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { isFiniteVec3, isRecord } from './hardpointGeometry';
import { gallerySeatGroup } from './hardpointSeatRules';
import {
  ChassisSource,
  SectionCutMode,
  type ISectionCut,
} from './hardpointTypes';
import {
  isSideTorso,
  SectionId,
  sectionTreeForConfiguration,
} from './sectionHierarchy';

export const GROUP_VALUES: ReadonlySet<string> = new Set(
  Object.values(MechPartGroup),
);
const CUT_MODE_VALUES: ReadonlySet<string> = new Set(
  Object.values(SectionCutMode),
);

export function isSectionId(
  value: unknown,
  allowed: ReadonlySet<string>,
): value is SectionId {
  return typeof value === 'string' && allowed.has(value);
}

export enum GalleryCutRole {
  PRIMARY = 'primary',
  LEG_DETAIL = 'leg-detail',
  WAIST_TRIM = 'waist-trim',
}

/** A conversion waist above the leg armor leaves the underside of the
 * torso in the lower group. A side torso may clip that band with a
 * vertical plane through its own upper wall, above a floor and with capped
 * walls. A tilted wall is met where it crosses the plane's point.
 *
 * A vertical plane also crosses whatever stands below the waist, and where
 * that is open, as on a print's soles, no cap closes. A level plane may clip
 * the band instead. Its box then ends on the wall, so the wall must be
 * upright and face outward: the box would meet a leaning wall in a line. */
function waistTrim(
  cut: Record<string, unknown>,
  node: SectionId,
  cuts: readonly ISectionCut[],
): boolean {
  if (
    !isSideTorso(node) ||
    cut.group !== MechPartGroup.Lower ||
    cut.mode !== SectionCutMode.CLIP_AND_CAP ||
    cut.clipBounds !== true ||
    !isRecord(cut.plane) ||
    !isRecord(cut.bounds)
  )
    return false;
  const { lo, hi } = cut.bounds;
  const { normal, point } = cut.plane;
  if (
    !isFiniteVec3(lo) ||
    !isFiniteVec3(hi) ||
    !isFiniteVec3(normal) ||
    !isFiniteVec3(point) ||
    !lo.every((v, i) => v < hi[i]) ||
    normal[1] !== 0
  )
    return false;
  const upright = Math.abs(normal[0]) === 1 && normal[2] === 0;
  const level = normal[0] === 0 && normal[2] === 1;
  if (!upright && !level) return false;
  const outward = node === SectionId.LEFT_TORSO ? -1 : 1;
  // A level plane has no side of its own, so the box face must give one.
  if (level && (outward < 0 ? hi[0] : lo[0]) !== point[0]) return false;
  return cuts.some((c) => {
    if (
      c?.section !== node ||
      c.group !== MechPartGroup.Upper ||
      c.mode !== SectionCutMode.CLIP_AND_CAP ||
      !isRecord(c.plane) ||
      !isFiniteVec3(c.plane.point) ||
      !isFiniteVec3(c.plane.normal)
    )
      return false;
    const n = c.plane.normal,
      p = c.plane.point;
    if (
      level
        ? n[0] !== outward || n[1] !== 0 || n[2] !== 0
        : Math.sign(n[0]) !== normal[0]
    )
      return false;
    const length = Math.hypot(n[0], n[1], n[2]);
    const offset =
      n[0] * (point[0] - p[0]) +
      n[1] * (point[1] - p[1]) +
      n[2] * (point[2] - p[2]);
    return length > 0 && Math.abs(offset / length) <= 1e-6;
  });
}

/** The source print can carry a detached sliver of a thigh above the
 * twist joint. Require the normal lower leg cut too. The mesh audit must
 * prove that every selected upper shell belongs to that exact leg. */
export function galleryCutRole(
  cut: unknown,
  configuration: MechConfiguration,
  rigid: boolean,
  cuts: readonly ISectionCut[],
): GalleryCutRole | undefined {
  if (!isRecord(cut)) return;
  const node = sectionTreeForConfiguration(configuration).find(
    (n) => n.id === cut.section,
  );
  if (!node) return;
  if (cut.group === gallerySeatGroup(node.location, rigid, cuts))
    return GalleryCutRole.PRIMARY;
  if (
    !rigid &&
    configuration === MechConfiguration.BIPED &&
    waistTrim(cut, node.id, cuts)
  )
    return GalleryCutRole.WAIST_TRIM;
  if (
    rigid ||
    configuration !== MechConfiguration.BIPED ||
    (node.id !== SectionId.LEFT_THIGH && node.id !== SectionId.RIGHT_THIGH) ||
    cut.group !== MechPartGroup.Upper ||
    cut.mode !== SectionCutMode.REMOVE_SHELLS ||
    cut.clipBounds ||
    !isRecord(cut.plane) ||
    !isRecord(cut.bounds)
  )
    return;
  const { lo, hi } = cut.bounds;
  const { normal, point } = cut.plane;
  if (
    isFiniteVec3(lo) &&
    isFiniteVec3(hi) &&
    isFiniteVec3(normal) &&
    isFiniteVec3(point) &&
    lo.every((v, i) => v < hi[i]) &&
    (node.id === SectionId.LEFT_THIGH ? hi[0] < 0 : lo[0] > 0) &&
    normal[0] === 0 &&
    normal[1] === 0 &&
    normal[2] === -1 &&
    point[2] === hi[2] &&
    cuts.some((c) => c?.section === node.id && c.group === MechPartGroup.Lower)
  )
    return GalleryCutRole.LEG_DETAIL;
  return undefined;
}

/** A prepared body may cap the walls of its upper head and side-torso cuts
 * only. Hull fused across the box leaves its rim on the walls: the Catapult
 * C1's cockpit above the centre-torso housings, and its side torsos above the
 * hips. */
function preparedCap(cut: Record<string, unknown>): boolean {
  return (
    cut.group === MechPartGroup.Upper &&
    (cut.section === SectionId.HEAD || isSideTorso(cut.section))
  );
}

export function validateSectionCuts(
  cuts: unknown,
  errors: string[],
  sections: ReadonlySet<string>,
  rigid: boolean,
  source: unknown,
  configuration: MechConfiguration,
): void {
  if (!Array.isArray(cuts)) {
    errors.push('sectionCuts must be an array');
    return;
  }
  const candidate = source === ChassisSource.GALLERY_CANDIDATE;
  const prepared = source === ChassisSource.PREPARED_BODY;
  for (let i = 0; i < cuts.length; i++) {
    const cut = cuts[i];
    const where = `SectionCut[${i}]`;
    if (!isRecord(cut)) {
      errors.push(`${where}: must be an object`);
      continue;
    }
    if (!isSectionId(cut.section, sections)) {
      errors.push(`${where}: unknown section ${String(cut.section)}`);
    }
    if (typeof cut.group !== 'string' || !GROUP_VALUES.has(cut.group)) {
      errors.push(`${where}: invalid group ${String(cut.group)}`);
    } else if (
      candidate &&
      isSectionId(cut.section, sections) &&
      !galleryCutRole(cut, configuration, rigid, cuts)
    ) {
      errors.push(`${where}: wrong motion group for ${cut.section}`);
    }
    if (typeof cut.mode !== 'string' || !CUT_MODE_VALUES.has(cut.mode)) {
      errors.push(`${where}: invalid mode ${String(cut.mode)}`);
    }
    if (cut.clipBounds !== undefined && typeof cut.clipBounds !== 'boolean') {
      errors.push(`${where}: clipBounds must be a boolean`);
    } else if (
      cut.clipBounds &&
      (!(candidate || (prepared && preparedCap(cut))) ||
        cut.mode !== SectionCutMode.CLIP_AND_CAP ||
        !cut.bounds)
    ) {
      const needs = prepared
        ? 'upper clip-and-cap head or side-torso cut'
        : 'gallery clip-and-cap cut';
      errors.push(`${where}: clipBounds requires a bounded ${needs}`);
    }
    if (!isRecord(cut.plane)) {
      errors.push(`${where}: plane must be an object`);
    } else {
      if (!isFiniteVec3(cut.plane.point)) {
        errors.push(`${where}: plane.point must be a finite Vec3`);
      }
      if (!isFiniteVec3(cut.plane.normal)) {
        errors.push(`${where}: plane.normal must be a finite Vec3`);
      } else {
        const len = Math.hypot(
          cut.plane.normal[0],
          cut.plane.normal[1],
          cut.plane.normal[2],
        );
        if (!(len > 0)) {
          errors.push(`${where}: plane.normal must be non-zero`);
        }
      }
    }
    if (cut.bounds !== undefined) {
      if (!isRecord(cut.bounds)) {
        errors.push(`${where}: bounds must be an object`);
      } else if (!isFiniteVec3(cut.bounds.lo) || !isFiniteVec3(cut.bounds.hi)) {
        errors.push(`${where}: bounds.lo and bounds.hi must be finite Vec3`);
      } else {
        for (let k = 0; k < 3; k++) {
          if (cut.bounds.lo[k] > cut.bounds.hi[k]) {
            errors.push(`${where}: bounds.lo[${k}] exceeds bounds.hi[${k}]`);
          }
        }
      }
    }
  }
}
