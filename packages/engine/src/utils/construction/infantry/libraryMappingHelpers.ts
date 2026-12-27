/**
 * Infantry catalog <-> editor enum mapping helpers for `libraryMapping.ts`.
 *
 * Pinned MegaMek 48fcb2f64:
 *   - ConvInfantry.java:106-125 (specialization bitmasks)
 *   - ConvInfantry.java:1980-2016; BLKInfantryFile.java:96-111 (motion_type)
 *   - MiscType.create*InfArmor (kit names in java-registry.json)
 */

import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { InfantryMotive } from '@/types/unit/InfantryInterfaces';
import {
  InfantryArmorKit,
  InfantrySpecialization,
} from '@/types/unit/PersonnelInterfaces';

import { infantryBVArmorFlags } from './infantryBVFactors';
import { getInfantryKitDivisor } from './nativeArmorKits';

export const SPEC_COMBAT_ENGINEERS = 63; // bits 0..5
const SPEC_BRIDGE_ENGINEERS = 1;
const SPEC_MARINES = 64;
const SPEC_MOUNTAIN_TROOPS = 128;
export const SPEC_PARAMEDICS = 256;
export const SPEC_PARATROOPS = 512;
export const SPEC_TAG_TROOPS = 1024;
const SPEC_XCT = 2048;
export const SPEC_SCUBA = 4096;

export const EDITOR_ARMOR_KIT_TO_MEGAMEK: Readonly<
  Record<InfantryArmorKit, string | undefined>
> = {
  [InfantryArmorKit.NONE]: undefined,
  [InfantryArmorKit.STANDARD]: 'Generic Infantry Kit',
  [InfantryArmorKit.FLAK]: 'Flak, Standard',
  [InfantryArmorKit.ABLATIVE]: 'Ablative, Standard',
  [InfantryArmorKit.SNEAK_CAMO]: 'Sneak Suit (Camo)',
  [InfantryArmorKit.SNEAK_IR]: 'Sneak Suit (IR)',
  [InfantryArmorKit.SNEAK_ECM]: 'Sneak Suit (ECM)',
  [InfantryArmorKit.SNEAK_CAMO_IR]: 'Sneak Suit (Camo/IR)',
  [InfantryArmorKit.SNEAK_IR_ECM]: 'Sneak Suit (IR/ECM)',
  [InfantryArmorKit.SNEAK_COMPLETE]: 'Sneak Suit (Camo/IR/ECM)',
  [InfantryArmorKit.CLAN]: 'Clan Armor Kit (All)',
  [InfantryArmorKit.ENVIRONMENTAL]: 'Environment Suit, Light',
};

const SQUAD_MOTION_TO_MOTIVE: Readonly<
  Record<SquadMotionType, InfantryMotive>
> = {
  [SquadMotionType.FOOT]: InfantryMotive.FOOT,
  [SquadMotionType.JUMP]: InfantryMotive.JUMP,
  [SquadMotionType.MOTORIZED]: InfantryMotive.MOTORIZED,
  [SquadMotionType.MECHANIZED]: InfantryMotive.MECHANIZED_TRACKED,
  [SquadMotionType.TRACKED]: InfantryMotive.MECHANIZED_TRACKED,
  [SquadMotionType.WHEELED]: InfantryMotive.MECHANIZED_WHEELED,
  [SquadMotionType.HOVER]: InfantryMotive.MECHANIZED_HOVER,
  [SquadMotionType.VTOL]: InfantryMotive.MECHANIZED_VTOL,
  [SquadMotionType.UMU]: InfantryMotive.FOOT,
  [SquadMotionType.BEAST]: InfantryMotive.FOOT,
};

/** Map legacy SquadMotionType to construction InfantryMotive. */
export function infantryMotiveForMotionType(
  motionType: SquadMotionType,
): InfantryMotive {
  return SQUAD_MOTION_TO_MOTIVE[motionType] ?? InfantryMotive.FOOT;
}

export function blkMotionTypeForEditor(
  motive: InfantryMotive,
  motionType: SquadMotionType,
): string {
  if (motionType === SquadMotionType.UMU && motive === InfantryMotive.FOOT)
    return 'SCUBA';
  switch (motive) {
    case InfantryMotive.FOOT:
      return 'Leg';
    case InfantryMotive.JUMP:
      return 'Jump';
    case InfantryMotive.MOTORIZED:
      return 'Motorized';
    case InfantryMotive.MECHANIZED_TRACKED:
      return 'Tracked';
    case InfantryMotive.MECHANIZED_WHEELED:
      return 'Wheeled';
    case InfantryMotive.MECHANIZED_HOVER:
      return 'Hover';
    case InfantryMotive.MECHANIZED_VTOL:
      return 'VTOL';
  }
}

export function mapSourceSpecialization(
  mask: number | undefined,
): InfantrySpecialization {
  const bits = mask ?? 0;
  if (bits & SPEC_COMBAT_ENGINEERS) return InfantrySpecialization.ENGINEER;
  if (bits & SPEC_MARINES) return InfantrySpecialization.MARINE;
  if (bits & SPEC_MOUNTAIN_TROOPS) return InfantrySpecialization.MOUNTAIN;
  if (bits & SPEC_PARATROOPS) return InfantrySpecialization.PARATROOPER;
  if (bits & SPEC_TAG_TROOPS) return InfantrySpecialization.TAG;
  if (bits & SPEC_XCT) return InfantrySpecialization.XCT;
  return InfantrySpecialization.NONE;
}

export function specializationBitFor(spec: InfantrySpecialization): number {
  switch (spec) {
    case InfantrySpecialization.ENGINEER:
      return SPEC_BRIDGE_ENGINEERS;
    case InfantrySpecialization.MARINE:
      return SPEC_MARINES;
    case InfantrySpecialization.MOUNTAIN:
      return SPEC_MOUNTAIN_TROOPS;
    case InfantrySpecialization.PARATROOPER:
      return SPEC_PARATROOPS;
    case InfantrySpecialization.TAG:
      return SPEC_TAG_TROOPS;
    case InfantrySpecialization.XCT:
      return SPEC_XCT;
    case InfantrySpecialization.NONE:
    case InfantrySpecialization.ANTI_MECH:
      return 0;
  }
}

export interface IInfantryArmorSource {
  readonly armorKit?: string | null;
  readonly armorFlags?: readonly string[];
  readonly customArmorName?: string;
  readonly customArmorDamageDivisor?: number;
  readonly equipment?: readonly {
    readonly id: string;
    readonly name?: string;
    readonly location?: string;
  }[];
}

/** Name (or id) of the first TROOPERS row that names a known armor kit. */
export function trooperArmorKitName(
  rows: ReadonlyArray<{
    readonly id: string;
    readonly name?: string;
    readonly location?: string;
  }>,
): string | undefined {
  return rows
    .filter((row) => row.location === 'TROOPERS')
    .map((row) => row.name ?? row.id)
    .find((name) => getInfantryKitDivisor(name) !== undefined);
}

export function mapSourceArmorKit(
  source: IInfantryArmorSource,
): InfantryArmorKit {
  const exact = Object.values(InfantryArmorKit).find(
    (kit) => kit === source.armorKit,
  );
  if (exact && exact !== InfantryArmorKit.NONE) return exact;

  const trooperKit = trooperArmorKitName(source.equipment ?? []);
  const kitName =
    typeof source.armorKit === 'string' &&
    source.armorKit &&
    source.armorKit !== InfantryArmorKit.NONE
      ? source.armorKit
      : trooperKit;
  const sourceFlags: unknown = source.armorFlags;
  const flags = new Set([
    ...(Array.isArray(sourceFlags)
      ? sourceFlags
          .filter((flag): flag is string => typeof flag === 'string')
          .map((flag) => flag.toLowerCase())
      : []),
    ...infantryBVArmorFlags({}, kitName),
  ]);
  const camo = flags.has('sneakcamo');
  const ir = flags.has('sneakir');
  const ecm = flags.has('sneakecm');
  if (camo && ir && ecm) return InfantryArmorKit.SNEAK_COMPLETE;
  if (camo && ir) return InfantryArmorKit.SNEAK_CAMO_IR;
  if (ir && ecm) return InfantryArmorKit.SNEAK_IR_ECM;
  if (camo) return InfantryArmorKit.SNEAK_CAMO;
  if (ir) return InfantryArmorKit.SNEAK_IR;
  if (ecm) return InfantryArmorKit.SNEAK_ECM;

  const lower = (kitName ?? '').toLowerCase();
  if (lower.includes('clan armor kit') || lower === 'clankit')
    return InfantryArmorKit.CLAN;
  if (lower.includes('ablative')) return InfantryArmorKit.ABLATIVE;
  if (lower.includes('flak')) return InfantryArmorKit.FLAK;
  if (
    lower.includes('environment suit') ||
    lower.includes('spacesuit') ||
    flags.has('spacesuit')
  )
    return InfantryArmorKit.ENVIRONMENTAL;

  if (
    kitName ||
    source.customArmorName ||
    (source.customArmorDamageDivisor ?? 1) !== 1 ||
    flags.has('dest') ||
    flags.has('encumberingarmor')
  )
    return InfantryArmorKit.STANDARD;

  return InfantryArmorKit.NONE;
}

/** Native infantry may carry their Beast:* declaration in either field. */
export function sourceBeastMount(
  beastMount: string | undefined,
  motiveType: string | undefined,
): string | undefined {
  return (
    beastMount ?? (motiveType?.startsWith('Beast:') ? motiveType : undefined)
  );
}

export function mapSourceMotion(
  rawMotionType: string | undefined,
): { motionType: SquadMotionType; infantryMotive: InfantryMotive } | undefined {
  const motionType =
    rawMotionType === 'SUBMARINE'
      ? SquadMotionType.UMU
      : Object.entries(SquadMotionType).find(
          ([key]) => key === rawMotionType,
        )?.[1];
  if (!motionType) return undefined;
  return {
    motionType,
    infantryMotive: infantryMotiveForMotionType(motionType),
  };
}

export function parseAugmentationTokens(text: string | undefined): string[] {
  if (!text) return [];
  return text
    .split(',')
    .map((token) => token.trim())
    .filter(Boolean);
}
