/**
 * Single-owner per-chassis hardpoint table schema, validator, and omission
 * predicate unifying procedural recipes and prepared mount bodies.
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 */
import { MechPartGroup } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { isBipedLocation } from '@/types/construction/MechConfigTypes';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import { isUntwistedLegWeaponLocation } from '@/utils/gameplay/weaponMountFiringArc';

import { frameErrors, type IFrame, type ISectionJoint } from './frames';
import { SectionId, effectiveSection, sectionParent } from './sectionHierarchy';

export enum ChassisSource {
  PROCEDURAL_RECIPE = 'procedural-recipe',
  PREPARED_BODY = 'prepared-body',
}

export enum HardpointFacing {
  FRONT = 'front',
  REAR = 'rear',
}

export enum HardpointAnchorKind {
  SEAT = 'seat',
  PROCEDURAL = 'procedural',
}

export interface ISeatAnchor {
  readonly kind: HardpointAnchorKind.SEAT;
  readonly seatId: string;
  /** Reviewed rest frame in body units (contract.ts seat `rest`). */
  readonly rest: IFrame;
}

export interface IProceduralAnchor {
  readonly kind: HardpointAnchorKind.PROCEDURAL;
}

export type HardpointAnchor = ISeatAnchor | IProceduralAnchor;

export interface IHardpoint {
  /** Seat id, or `${locationSlug}/${facing}` for procedural hardpoints. */
  readonly id: string;
  readonly section: SectionId;
  readonly location: MechLocation;
  readonly facing: HardpointFacing;
  readonly group: MechPartGroup;
  readonly anchor: HardpointAnchor;
  /** Seat `allowed` weapon keys (prepared bodies). */
  readonly allowed?: readonly string[];
}

export interface IChassisHardpointTable {
  readonly version: 1;
  /** Recipe referenceId, or prepared body recipe id. */
  readonly chassisId: string;
  readonly source: ChassisSource;
  readonly configuration: MechConfiguration.BIPED;
  /** Physically present sections, canonical order. */
  readonly sections: readonly SectionId[];
  /** Per-section rest joints; empty array when joints are not authored. */
  readonly joints: readonly ISectionJoint[];
  readonly hardpoints: readonly IHardpoint[];
}

const SECTION_VALUES: ReadonlySet<string> = new Set(Object.values(SectionId));
const SOURCE_VALUES: ReadonlySet<string> = new Set(
  Object.values(ChassisSource),
);
const FACING_VALUES: ReadonlySet<string> = new Set(
  Object.values(HardpointFacing),
);
const GROUP_VALUES: ReadonlySet<string> = new Set(Object.values(MechPartGroup));

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isSectionId(value: unknown): value is SectionId {
  return typeof value === 'string' && SECTION_VALUES.has(value);
}

function isVec3Shape(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((n) => typeof n === 'number')
  );
}

function validateFrame(value: unknown, where: string, errors: string[]): void {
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
  if (value.configuration !== MechConfiguration.BIPED) {
    errors.push('configuration must be Biped');
  }

  if (!Array.isArray(value.sections)) {
    errors.push('sections must be an array');
  } else {
    const seenSections = new Set<string>();
    for (const s of value.sections) {
      if (!isSectionId(s)) {
        errors.push(`Unknown section: ${String(s)}`);
      } else if (seenSections.has(s)) {
        errors.push(`Duplicate section: ${s}`);
      } else {
        seenSections.add(s);
      }
    }
  }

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
      if (!isSectionId(joint.section)) {
        errors.push(`${where}: unknown section ${String(joint.section)}`);
      } else if (seenJoints.has(joint.section)) {
        errors.push(`${where}: duplicate joint for section ${joint.section}`);
      } else {
        seenJoints.add(joint.section);
        const expectedParent = sectionParent(joint.section);
        if (!isSectionId(joint.parent) || joint.parent !== expectedParent) {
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
      if (!isSectionId(hp.section)) {
        errors.push(`${where}: unknown section ${String(hp.section)}`);
      }
      const validLoc =
        typeof hp.location === 'string' &&
        isBipedLocation(hp.location as MechLocation);
      if (!validLoc) {
        errors.push(
          `${where}: non-biped or unknown location ${String(hp.location)}`,
        );
      }
      if (typeof hp.facing !== 'string' || !FACING_VALUES.has(hp.facing)) {
        errors.push(`${where}: invalid facing ${String(hp.facing)}`);
      }
      if (typeof hp.group !== 'string' || !GROUP_VALUES.has(hp.group)) {
        errors.push(`${where}: invalid group ${String(hp.group)}`);
      } else if (validLoc) {
        const expectedGroup = isUntwistedLegWeaponLocation(
          hp.location as string,
        )
          ? MechPartGroup.Lower
          : MechPartGroup.Upper;
        if (hp.group !== expectedGroup) {
          errors.push(
            `${where}: location ${hp.location as string} requires group ${expectedGroup}, got ${hp.group}`,
          );
        }
      }
      if (!isRecord(hp.anchor)) {
        errors.push(`${where}: anchor must be an object`);
      } else if (hp.anchor.kind === HardpointAnchorKind.PROCEDURAL) {
        // valid procedural anchor
      } else if (hp.anchor.kind === HardpointAnchorKind.SEAT) {
        if (!isNonEmptyString(hp.anchor.seatId)) {
          errors.push(`${where}: seat anchor requires non-empty seatId`);
        }
        validateFrame(hp.anchor.rest, `${where} seat`, errors);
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
    }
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
