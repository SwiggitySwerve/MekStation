import { z } from 'zod';

import type { IUnitContract } from '@/types/contracts';

import { formatTechType } from '@/services/conversion/BlkExportServiceCore.formatters';
import {
  getBlkProtoEquipmentByLocation,
  readBlkProtoBooster,
} from '@/services/conversion/BlkProtoEquipment';
import { readBlkProtoEquipmentEntry } from '@/services/conversion/BlkProtoEquipmentEntry';
import {
  type BattleArmorState,
  createDefaultBattleArmorState,
} from '@/stores/battleArmorState';
import {
  type ProtoMechState,
  createDefaultProtoMechState,
} from '@/stores/protoMechState';
import { resolveUnitChassisTechBase } from '@/types/construction/TechBaseConfiguration';
import {
  BattleArmorLocation,
  ProtoMechLocation,
} from '@/types/construction/UnitLocation';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { BAArmorType } from '@/types/unit/BattleArmorInterfaces';
import {
  BattleArmorChassisType,
  ManipulatorType,
} from '@/types/unit/PersonnelInterfaces';
import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import {
  battleArmorEditorSchema,
  protoMechEditorSchema,
  renewSmallUnitMounts,
} from '@/types/unit/SmallUnitSerialization';
import { mapBattleArmorContractArmor } from '@/utils/construction/battlearmor/battleArmorBVAdapter';
import { isBAPersonnelMountItem } from '@/utils/construction/battlearmor/battleArmorCapabilities';
import { placeBattleArmorContractMount } from '@/utils/construction/battlearmor/libraryMapping';
import { parseBattleArmorManipulator } from '@/utils/construction/battlearmor/manipulators';
import { isMechanicalJumpBoosterMount } from '@/utils/construction/battlearmor/propulsionSync';
import {
  encodeBattleArmorMountEquipmentId,
  parseBattleArmorEquipmentLine,
} from '@/utils/construction/battlearmor/sourceEquipment';
import { deriveBattleArmorSuitMassFromState } from '@/utils/construction/battlearmor/suitMass';
import { parseBattleArmorCatalogWeightClass } from '@/utils/construction/battlearmor/weightClass';
import {
  computeProtoEngineRating,
  computeProtoStructure,
  computeRunMP,
  getProtoWeightClass,
  readSavedProtoChassis,
} from '@/utils/construction/protomech';
import { PROTO_ARMOR_CODES } from '@/utils/construction/protomech/armorType';
import { isProtoMagneticClampEquipment } from '@/utils/construction/protomech/systemEquipment';

import {
  mapRulesLevel,
  mapTechBase,
  mapUnitTechBaseIdentity,
} from './componentMappers';
import { UnsupportedUnitConfigurationError } from './movementConfiguration';

export { PROTO_ARMOR_CODES } from '@/utils/construction/protomech/armorType';

function enumValue<T extends string>(
  values: Record<string, T>,
  key: string,
): T {
  const result = Object.hasOwn(values, key) ? values[key] : undefined;
  if (result === undefined)
    throw new UnsupportedUnitConfigurationError(
      'The editor cannot open this unit configuration yet.',
    );
  return result;
}
function identity(definition: IUnitContract) {
  const {
    chassis,
    model = '',
    techBase,
    year,
    rulesLevel,
    mulId,
  } = z
    .object({
      chassis: z.string(),
      model: z.string().optional(),
      techBase: z.string(),
      year: z.number(),
      rulesLevel: z.string(),
      mulId: z.union([z.string(), z.number()]).optional(),
    })
    .parse(definition);
  return {
    chassis,
    model,
    name: `${chassis} ${model}`.trim(),
    techBase: mapTechBase(techBase),
    year,
    rulesLevel: mapRulesLevel(rulesLevel),
    mulId: String(mulId ?? -1),
  };
}

/** Project source facts; construction arithmetic stays with the ProtoMech owner. */
export function mapProtoMechDefinitionToState(
  definition: IUnitContract,
): ProtoMechState {
  if (definition.smallUnitEditor !== undefined) {
    const editor = protoMechEditorSchema.parse(definition.smallUnitEditor);
    const state = { ...createDefaultProtoMechState(), ...editor };
    return {
      ...state,
      // A record saved with the legacy Ultraheavy chassis reads as the biped it was.
      chassisType: readSavedProtoChassis(editor.chassisType),
      // Derive from tonnage so records saved under pre-parity buckets heal on reopen.
      weightClass: getProtoWeightClass(editor.tonnage),
      equipment: renewSmallUnitMounts(editor.equipment, state.id),
      ...mapUnitTechBaseIdentity('protomechs', definition),
    };
  }
  const source = z
    .object({
      tonnage: z.number(),
      isQuad: z.boolean(),
      isGlider: z.boolean(),
      hasMainGun: z.boolean(),
      armor: z.object({
        type: z.enum(
          Object.keys(PROTO_ARMOR_CODES) as (keyof typeof PROTO_ARMOR_CODES)[],
        ),
        byLocation: z.record(z.string(), z.number()),
      }),
      movement: z.object({ cruiseMP: z.number(), jumpMP: z.number() }),
    })
    .parse(definition);
  // Ultraheavy is a mass above 9 t, not a chassis (PMChassisView.java:205-207): a
  // heavy biped is a biped, as the quads and gliders above 9 t are theirs.
  const chassisType = source.isQuad
    ? ProtoChassis.QUAD
    : source.isGlider
      ? ProtoChassis.GLIDER
      : ProtoChassis.BIPED;
  const fields = identity(definition);
  const state = createDefaultProtoMechState({
    ...fields,
    tonnage: source.tonnage,
    chassisType,
  });
  const equipment = [...(definition.equipment ?? [])].map((item, index) => ({
    id: `${state.id}-${index}`,
    sourceRow: index,
    equipmentId: item.name ?? item.id,
    name: item.name ?? item.id,
    location:
      item.location === 'BODY'
        ? ProtoMechLocation.TORSO
        : enumValue(ProtoMechLocation, item.location),
    blkSource: {
      ...readBlkProtoEquipmentEntry(item.name ?? item.id),
      blockKey:
        item.location === 'BODY'
          ? 'Body'
          : enumValue(ProtoMechLocation, item.location),
    },
  }));
  const hasMyomerBooster = readBlkProtoBooster(
    getBlkProtoEquipmentByLocation(equipment),
    source.hasMainGun,
    formatTechType(fields.techBase, fields.rulesLevel),
  ).hasMyomerBooster;
  return {
    ...state,
    ...fields,
    walkMP: source.movement.cruiseMP,
    cruiseMP: source.movement.cruiseMP,
    flankMP: computeRunMP(source.movement.cruiseMP, hasMyomerBooster),
    jumpMP: source.movement.jumpMP,
    engineRating:
      definition.engine?.rating ??
      computeProtoEngineRating(
        source.tonnage,
        source.movement.cruiseMP,
        chassisType,
      ),
    hasMainGun: source.hasMainGun,
    mainGunWeaponId: equipment.find(
      (e) => e.location === ProtoMechLocation.MAIN_GUN,
    )?.equipmentId,
    hasMyomerBooster,
    hasMagneticClamps: equipment.some(isProtoMagneticClampEquipment),
    armorType: PROTO_ARMOR_CODES[source.armor.type],
    armorByLocation: {
      ...state.armorByLocation,
      ...Object.fromEntries(
        Object.entries(source.armor.byLocation).map(([location, value]) => [
          enumValue(ProtoMechLocation, location),
          value,
        ]),
      ),
    },
    structureByLocation: computeProtoStructure(
      source.tonnage,
      chassisType,
      source.hasMainGun,
    ),
    equipment,
    librarySource: definition,
    ...mapUnitTechBaseIdentity('protomechs', definition),
  };
}

/** Existing BA stores retain suit mounts separately from squad/trooper locations. */
export function mapBattleArmorDefinitionToState(
  definition: IUnitContract,
): BattleArmorState {
  if (definition.smallUnitEditor !== undefined) {
    const editor = battleArmorEditorSchema.parse(definition.smallUnitEditor);
    const { weightPerTrooper: _ignoredWeightPerTrooper, ...editorState } =
      editor;
    const state = { ...createDefaultBattleArmorState(), ...editorState };
    const reopened: BattleArmorState = {
      ...state,
      ...(definition.armor?.sourceTechLevel !== undefined
        ? { sourceArmorTech: definition.armor.sourceTechLevel }
        : {}),
      ...(definition.isExoskeleton !== undefined
        ? { isExoskeleton: definition.isExoskeleton }
        : {}),
      ...(definition.clanExoWithoutHarJel !== undefined
        ? { clanExoWithoutHarJel: definition.clanExoWithoutHarJel }
        : {}),
      ...(editor.hasTurretMount &&
      editor.turretSize === undefined &&
      definition.turretSize !== undefined
        ? {
            turretSize: definition.turretSize,
            ...(editor.hasModularTurret === undefined &&
            definition.hasModularTurret !== undefined
              ? { hasModularTurret: definition.hasModularTurret }
              : {}),
          }
        : {}),
      equipment: renewSmallUnitMounts(editor.equipment, state.id),
      ...mapUnitTechBaseIdentity('battlearmor', definition),
    };
    // Derive actual per-suit mass from current edited inputs (TestBattleArmor.java:1293-1305)
    // so pre-Phase-2 snapshots heal from class budget caps and unavailable inputs remain NaN.
    const weightPerTrooper = deriveBattleArmorSuitMassFromState(
      reopened.librarySource === undefined
        ? reopened
        : { ...reopened, isModified: true },
    ).perSuitMassKg;
    return {
      ...reopened,
      weightPerTrooper,
    };
  }
  const source = z
    .object({
      squadSize: z.number().int().positive(),
      weightClass: z.string(),
      chassisType: z.string(),
      motionType: z.string(),
      armorPerTrooper: z.number().int().nonnegative(),
      armor: z.object({
        type: z.string(),
        sourceTechLevel: z.number().int().gte(-1).optional(),
      }),
      movement: z.object({
        groundMP: z.number().int().nonnegative(),
        jumpMP: z.number().int().nonnegative(),
        umuMP: z.number().int().nonnegative(),
      }),
      manipulators: z.object({
        leftArm: z.string().nullable(),
        rightArm: z.string().nullable(),
      }),
    })
    .parse(definition);
  const fields = identity(definition);
  // BattleArmor.java:953-987 (48fcb2f64): Clan chassis ignore missile burden.
  if (definition.techBase === 'MIXED')
    fields.techBase =
      resolveUnitChassisTechBase('battlearmor', definition) ?? fields.techBase;
  const state = createDefaultBattleArmorState(fields);
  const weightClass = parseBattleArmorCatalogWeightClass(source.weightClass);
  if (weightClass === undefined) {
    throw new UnsupportedUnitConfigurationError(
      'The editor cannot open this unit configuration yet.',
    );
  }
  const { armorType, baArmorType } = mapBattleArmorContractArmor(
    source.armor.type,
  );
  const manipulator = (value: string | null) => {
    // Raw-BLK imports before row 2.2.33 wrote the editor's "None"; the
    // catalog and current imports write null (battlearmor/RULES.md).
    if (value === 'None')
      throw new UnsupportedUnitConfigurationError(
        'This battle armor was imported before manipulators were read from its BLK. Re-import the BLK file to open it in the editor.',
      );
    const result = parseBattleArmorManipulator(value);
    if (value && result === ManipulatorType.NONE)
      throw new UnsupportedUnitConfigurationError(
        'The battle armor editor cannot open this manipulator type yet.',
      );
    return result;
  };
  const equipment = [...(definition.equipment ?? [])].map((item, index) => {
    // Raw-BLK imports carry suit location and AP as line tokens in the squad.
    const placed = placeBattleArmorContractMount({
      equipmentId: encodeBattleArmorMountEquipmentId(item),
      name: item.name ?? item.id,
      location:
        item.location === 'NONE'
          ? BattleArmorLocation.SQUAD
          : enumValue(BattleArmorLocation, item.location),
      unitLocation: item.unitLocation,
      isAPMMounted: item.isAPMMounted,
    });
    return {
      id: `${state.id}-${index}`,
      sourceRow: index,
      equipmentId: placed.equipmentId,
      name: placed.name,
      location: placed.location,
      unitLocation: item.unitLocation,
      isAPMount: placed.isAPMount,
      isTurretMounted: placed.location === BattleArmorLocation.TURRET,
      isModular: false,
    };
  });
  const mapped: BattleArmorState = {
    ...state,
    ...fields,
    squadSize: source.squadSize,
    weightClass,
    weightPerTrooper: Number.NaN,
    chassisType: enumValue(BattleArmorChassisType, source.chassisType),
    motionType: enumValue(
      SquadMotionType,
      source.motionType === 'GROUND' ? 'FOOT' : source.motionType,
    ),
    groundMP: source.movement.groundMP,
    jumpMP: source.movement.jumpMP,
    umuMP: source.movement.umuMP,
    armorPerTrooper: source.armorPerTrooper,
    armorType,
    ...(source.armor.sourceTechLevel !== undefined
      ? { sourceArmorTech: source.armor.sourceTechLevel }
      : {}),
    baArmorType,
    leftManipulator: manipulator(source.manipulators.leftArm),
    rightManipulator: manipulator(source.manipulators.rightArm),
    hasMechanicalJumpBoosters: equipment.some(isMechanicalJumpBoosterMount),
    // A raw-BLK import has no AP flag of its own; its mounted items name it.
    hasAPMount:
      (definition.hasAntiPersonnelMount ?? false) ||
      equipment.some((mount) =>
        isBAPersonnelMountItem(
          parseBattleArmorEquipmentLine(mount.equipmentId, 0).equipName,
        ),
      ),
    hasModularMount: definition.hasModularWeaponMount ?? false,
    hasTurretMount:
      definition.turretSize !== undefined
        ? definition.turretSize > 0
        : equipment.some((e) => e.isTurretMounted),
    ...(definition.turretSize !== undefined
      ? { turretSize: definition.turretSize }
      : {}),
    ...(definition.hasModularTurret !== undefined
      ? { hasModularTurret: definition.hasModularTurret }
      : {}),
    ...(definition.isExoskeleton !== undefined
      ? { isExoskeleton: definition.isExoskeleton }
      : {}),
    ...(definition.clanExoWithoutHarJel !== undefined
      ? { clanExoWithoutHarJel: definition.clanExoWithoutHarJel }
      : {}),
    hasStealthSystem: baArmorType.startsWith('Stealth'),
    stealthType: baArmorType.startsWith('Stealth') ? baArmorType : undefined,
    hasMimeticArmor: baArmorType === BAArmorType.MIMETIC,
    hasFireResistantArmor: baArmorType === BAArmorType.FIRE_RESISTANT,
    equipment,
    librarySource: definition,
    ...mapUnitTechBaseIdentity('battlearmor', definition),
  };
  return {
    ...mapped,
    weightPerTrooper: deriveBattleArmorSuitMassFromState(mapped).perSuitMassKg,
  };
}
