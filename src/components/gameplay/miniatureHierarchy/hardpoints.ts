/**
 * Single-owner per-chassis hardpoint table schema, validator, and omission
 * predicate unifying procedural recipes and prepared mount bodies.
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { MechPartGroup } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import { getLocationsForConfiguration } from '@/utils/mech/mechLocationRegistry';

import { isLauncherStyle } from '../miniatureAssets/weapons/layout';
import { isCabLaserLayout } from './cabLaserLayout';
import {
  GROUP_VALUES,
  isSectionId,
  validateSectionCuts,
} from './hardpointCutRules';
import {
  isRecord,
  validateFrame,
  validateSeatGeometry,
} from './hardpointGeometry';
import {
  isGalleryConfiguration,
  gallerySeatGroup,
  isFrontPanel,
  isBareShoulder,
  isCabLaserSeat,
  fixedHullBore,
  isWholeArmLauncherSeat,
} from './hardpointSeatRules';
import {
  ChassisSource,
  HardpointFacing,
  HardpointAnchorKind,
  SeatRole,
  HEEL_INSET,
  cutCapDepth,
  type IHardpoint,
  type IChassisHardpointTable,
} from './hardpointTypes';
import { isFiniteVec3 } from './hardpointValues';
import {
  SectionId,
  effectiveSection,
  sectionParent,
  sectionTreeForConfiguration,
} from './sectionHierarchy';
export {
  ChassisSource,
  HardpointFacing,
  HardpointAnchorKind,
  SeatRole,
  SectionCutMode,
  type ISectionCutPlane,
  type ISectionCutBounds,
  type ISectionCut,
  type IEmptyCoverSpec,
  needsEmptyCover,
  HEEL_INSET,
  type IPodFace,
  cutCapDepth,
  type IBarrelFit,
  type ISeatSaddle,
  type ICoverPlate,
  type ISeatAnchor,
  type IProceduralAnchor,
  type HardpointAnchor,
  type IHardpoint,
  type ISeatHardpoint,
  isPrimarySeat,
  type IChassisHardpointTable,
} from './hardpointTypes';
export {
  isGalleryConfiguration,
  gallerySeatGroup,
  isBareShoulder,
  isCabLaserSeat,
  isWholeArmLauncherSeat,
} from './hardpointSeatRules';
export { GalleryCutRole, galleryCutRole } from './hardpointCutRules';

const SOURCE_VALUES: ReadonlySet<string> = new Set(
  Object.values(ChassisSource),
);
const FACING_VALUES: ReadonlySet<string> = new Set(
  Object.values(HardpointFacing),
);
const SEAT_ROLE_VALUES: ReadonlySet<string> = new Set(Object.values(SeatRole));
function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function hardpointTableErrors(value: unknown): string[] {
  if (!isRecord(value)) {
    return ['Hardpoint table must be an object'];
  }
  const errors: string[] = [];

  if (value.version !== 1) {
    errors.push('Hardpoint table version must be 1');
  }
  if (!isNonEmptyString(value.chassisId)) {
    errors.push('chassisId must be a non-empty string');
  }
  if (typeof value.source !== 'string' || !SOURCE_VALUES.has(value.source)) {
    errors.push('Invalid chassis source');
  }
  const candidate = value.source === ChassisSource.GALLERY_CANDIDATE;
  const configuration = value.configuration;
  const supported =
    isGalleryConfiguration(configuration) &&
    (candidate || configuration === MechConfiguration.BIPED);
  if (!supported) {
    errors.push(
      candidate
        ? 'Unsupported gallery configuration'
        : 'configuration must be Biped',
    );
  }
  const rigid = candidate && value.rigid === true;
  if (value.rigid !== undefined && !rigid) {
    errors.push('Only gallery candidates may specify rigid: true');
  }
  const layout = supported ? configuration : MechConfiguration.BIPED;
  const locations = getLocationsForConfiguration(layout);
  const candidateCuts =
    candidate && Array.isArray(value.sectionCuts) ? value.sectionCuts : [];
  const anatomicalSections = new Set<string>(
    sectionTreeForConfiguration(layout).map((node) => node.id),
  );
  const seenSections = new Set<string>();

  if (!Array.isArray(value.sections)) {
    errors.push('sections must be an array');
  } else {
    for (const s of value.sections) {
      if (!isSectionId(s, anatomicalSections)) {
        errors.push(`Unknown section: ${String(s)}`);
      } else if (seenSections.has(s)) {
        errors.push(`Duplicate section: ${s}`);
      } else {
        seenSections.add(s);
      }
    }
  }

  // A generated seat, cut or joint may only use sections physically present
  // on this exact print. Legacy tables can describe alternate arm hardware.
  const allowedSections = candidate ? seenSections : anatomicalSections;
  if (!Array.isArray(value.joints)) {
    errors.push('joints must be an array');
  } else {
    const seenJoints = new Set<string>();
    for (let i = 0; i < value.joints.length; i++) {
      const joint = value.joints[i];
      const where = `Joint[${i}]`;
      if (!isRecord(joint)) {
        errors.push(`${where}: must be an object`);
        continue;
      }
      if (!isSectionId(joint.section, allowedSections)) {
        errors.push(`${where}: unknown section ${String(joint.section)}`);
      } else if (seenJoints.has(joint.section)) {
        errors.push(`${where}: duplicate joint for section ${joint.section}`);
      } else {
        seenJoints.add(joint.section);
        const expectedParent = sectionParent(joint.section);
        if (
          !isSectionId(joint.parent, allowedSections) ||
          joint.parent !== expectedParent
        ) {
          errors.push(
            `${where}: parent ${String(joint.parent)} disagrees with SECTION_TREE (expected ${String(expectedParent)})`,
          );
        }
      }
      validateFrame(joint.rest, where, errors);
    }
  }

  if (!Array.isArray(value.hardpoints)) {
    errors.push('hardpoints must be an array');
  } else {
    const seenIds = new Set<string>();
    for (let i = 0; i < value.hardpoints.length; i++) {
      const hp = value.hardpoints[i];
      const where =
        isRecord(hp) && isNonEmptyString(hp.id)
          ? `Hardpoint ${hp.id}`
          : `Hardpoint[${i}]`;
      if (!isRecord(hp)) {
        errors.push(`${where}: must be an object`);
        continue;
      }
      if (!isNonEmptyString(hp.id)) {
        errors.push(`${where}: id must be a non-empty string`);
      } else if (seenIds.has(hp.id)) {
        errors.push(`Duplicate hardpoint id: ${hp.id}`);
      } else {
        seenIds.add(hp.id);
      }
      if (!isSectionId(hp.section, allowedSections)) {
        errors.push(`${where}: unknown section ${String(hp.section)}`);
      }
      const validLoc =
        typeof hp.location === 'string' &&
        locations.includes(hp.location as MechLocation);
      if (!validLoc) {
        errors.push(
          `${where}: unknown location ${String(hp.location)} for ${layout}`,
        );
      } else if (
        candidate &&
        isSectionId(hp.section, allowedSections) &&
        effectiveSection(hp.section, hp.location as MechLocation) !== hp.section
      ) {
        errors.push(
          `${where}: section ${hp.section} does not belong to ${String(hp.location)}`,
        );
      }
      if (typeof hp.facing !== 'string' || !FACING_VALUES.has(hp.facing)) {
        errors.push(`${where}: invalid facing ${String(hp.facing)}`);
      }
      if (typeof hp.group !== 'string' || !GROUP_VALUES.has(hp.group)) {
        errors.push(`${where}: invalid group ${String(hp.group)}`);
      } else if (validLoc) {
        const fixed =
          candidate &&
          !rigid &&
          layout === MechConfiguration.QUAD &&
          fixedHullBore(hp, candidateCuts);
        const expectedGroup = fixed
          ? MechPartGroup.Lower
          : gallerySeatGroup(hp.location as MechLocation, rigid, candidateCuts);
        if (hp.group !== expectedGroup) {
          errors.push(
            `${where}: location ${hp.location as string} requires group ${expectedGroup}, got ${hp.group}`,
          );
        }
      }
      if (!isRecord(hp.anchor)) {
        errors.push(`${where}: anchor must be an object`);
      } else if (hp.anchor.kind === HardpointAnchorKind.PROCEDURAL) {
        if (candidate)
          errors.push(`${where}: gallery candidate requires a seat anchor`);
      } else if (hp.anchor.kind === HardpointAnchorKind.SEAT) {
        if (!isNonEmptyString(hp.anchor.seatId)) {
          errors.push(`${where}: seat anchor requires non-empty seatId`);
        } else if (candidate && hp.anchor.seatId !== hp.id) {
          errors.push(`${where}: seat anchor id differs from its hardpoint`);
        }
        validateFrame(hp.anchor.rest, `${where} seat`, errors);
        const { origins } = hp.anchor;
        if (
          origins !== undefined &&
          (!isRecord(origins) ||
            !Object.entries(origins).every(
              ([level, origin]) =>
                (level === 'board' || level === 'studio') &&
                isFiniteVec3(origin),
            ))
        )
          errors.push(
            `${where}: origins must hold a finite point for board or studio`,
          );
      } else {
        errors.push(`${where}: invalid anchor kind ${String(hp.anchor.kind)}`);
      }
      if (hp.allowed !== undefined) {
        if (
          !Array.isArray(hp.allowed) ||
          !hp.allowed.every((k) => isNonEmptyString(k))
        ) {
          errors.push(
            `${where}: allowed must be an array of non-empty strings`,
          );
        }
      }
      if (
        hp.role !== undefined &&
        (typeof hp.role !== 'string' || !SEAT_ROLE_VALUES.has(hp.role))
      ) {
        errors.push(`${where}: invalid role ${String(hp.role)}`);
      }
      if (hp.customOnly !== undefined && typeof hp.customOnly !== 'boolean') {
        errors.push(`${where}: customOnly must be a boolean`);
      }
      if (!candidate && hp.barrelFit !== undefined) {
        errors.push(`${where}: barrelFit requires a gallery candidate`);
      }
      if (
        isRecord(hp.podFace) &&
        hp.podFace.cutCap !== undefined &&
        (!candidate ||
          hp.podFace.cutCap !== true ||
          hp.podFace.profile !== undefined ||
          !isRecord(hp.emptyCover) ||
          hp.emptyCover.retainDoor !== undefined ||
          hp.emptyCover.width !== hp.podFace.width ||
          hp.emptyCover.height !== hp.podFace.height ||
          typeof hp.podFace.front !== 'number' ||
          typeof hp.emptyCover.depth !== 'number' ||
          !(cutCapDepth(hp.podFace.front, hp.emptyCover.depth) > 0))
      ) {
        errors.push(
          `${where}: cutCap requires a plain gallery plate with a matching backing behind the lip`,
        );
      }
      if (
        isRecord(hp.emptyCover) &&
        hp.emptyCover.retainDoor !== undefined &&
        (hp.emptyCover.retainDoor !== true ||
          !candidate ||
          configuration !== MechConfiguration.BIPED ||
          !isFrontPanel(hp, candidateCuts) ||
          !isRecord(hp.podFace) ||
          hp.podFace.profile !== undefined ||
          hp.podFace.width !== hp.emptyCover.width ||
          hp.podFace.height !== hp.emptyCover.height ||
          hp.podFace.front !== hp.collarFront)
      ) {
        errors.push(
          `${where}: retainDoor requires a matching plain front panel on a gallery torso or detachable arm pod`,
        );
      }
      if (
        hp.launcherGrade !== undefined &&
        (!candidate ||
          typeof hp.launcherGrade !== 'number' ||
          !(hp.launcherGrade > 0 && hp.launcherGrade <= 1) ||
          !isBareShoulder(hp) ||
          hp.weaponLayouts !== undefined)
      ) {
        errors.push(
          `${where}: launcherGrade requires a bare front gallery shoulder and a slope in (0, 1]`,
        );
      }
      const shoulder =
        candidate &&
        configuration === MechConfiguration.BIPED &&
        hp.launcherGrade === undefined &&
        isBareShoulder(hp);
      if (hp.weaponLayouts !== undefined) {
        const prepared =
          value.source === ChassisSource.PREPARED_BODY && !hp.customOnly;
        const wrist =
          candidate &&
          hp.customOnly === true &&
          hp.allowed === undefined &&
          hp.group === MechPartGroup.Upper &&
          hp.facing === HardpointFacing.FRONT &&
          (hp.section === SectionId.LEFT_FOREARM ||
            hp.section === SectionId.RIGHT_FOREARM) &&
          isRecord(hp.barrelFit);
        const cab =
          isCabLaserSeat(hp, configuration, rigid) &&
          isCabLaserLayout(hp.weaponLayouts, HEEL_INSET);
        const armRack =
          isWholeArmLauncherSeat(value, hp) &&
          Array.isArray(hp.weaponLayouts) &&
          hp.weaponLayouts.every(
            (l) =>
              Array.isArray(l?.slots) &&
              l.slots.length === 1 &&
              isLauncherStyle(l.slots[0]?.style),
          );
        if (
          (!prepared && !wrist && !armRack && !cab && !shoulder) ||
          !isRecord(hp.anchor) ||
          hp.anchor.kind !== HardpointAnchorKind.SEAT ||
          (hp.role ?? SeatRole.PRIMARY) !== SeatRole.PRIMARY
        )
          errors.push(
            `${where}: weaponLayouts require a prepared primary seat, a measured gallery wrist or one-piece launcher arm, a bare shoulder or a fitted quad cab bracket`,
          );
      }
      if (
        !candidate &&
        isRecord(hp.podFace) &&
        hp.podFace.profile !== undefined
      ) {
        errors.push(`${where}: launcher profiles require a gallery candidate`);
      }
      validateSeatGeometry(
        hp,
        where,
        errors,
        shoulder ? HEEL_INSET : undefined,
      );
    }
  }

  if (value.sectionCuts !== undefined) {
    validateSectionCuts(
      value.sectionCuts,
      errors,
      allowedSections,
      rigid,
      value.source,
      layout,
    );
  }

  return errors;
}

export function isChassisHardpointTable(
  value: unknown,
): value is IChassisHardpointTable {
  return hardpointTableErrors(value).length === 0;
}

/** True when the hardpoint's effective section is in `omitted`. */
export function hardpointOmitted(
  hardpoint: IHardpoint,
  omitted: readonly SectionId[],
): boolean {
  if (omitted.length === 0) return false;
  const section = effectiveSection(hardpoint.section, hardpoint.location);
  return section !== undefined && omitted.includes(section);
}
