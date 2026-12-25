import type { ArmorTypeEnum } from '@/types/construction/ArmorType';
import type { VehicleEngineType } from '@/types/construction/EngineType';
import type { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import type { IVehicleMountedEquipment } from '@/types/unit/VehicleInterfaces';

/**
 * The editor's facts as the shared vehicle source-rule owner's input
 * (STEP-4-ACCEPTANCE C, 3.2-vd 4a-1). The status bar validates current store
 * facts through validateVehicleSourceRules, the same owner the Tank, VTOL and
 * support handlers call; nothing here is a second copy of a rule. Each field is
 * taken from the owner the handlers use for it: BLK engine and armor codes
 * (the export encoders), maximum armor, the support size class and the
 * effective jump MP.
 */
import { encodeBlkArmorType } from '@/services/conversion/BlkArmorCodes';
import { encodeBlkEngine } from '@/services/conversion/blkEngineIdentity';
import { isSuperHeavyTank } from '@/services/conversion/blkVehicleArmorLayout';
import { editorArmorTechLevel } from '@/services/conversion/editorArmorIdentity';
import {
  resolveBarMaterialRating,
  barArmorTypeCode,
} from '@/types/construction/SupportArmorCodes';
import {
  TechBaseMode,
  type IUnitTechBaseIdentity,
} from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import type { VehicleSourceRuleInput } from './sourceRules';

import { getInstalledArmorAllocation, getTotalVehicleArmor } from './armor';
import {
  getSupportVehicleMaxTotalArmor,
  getTankMaxTotalArmor,
} from './armorLimits';
import { getSupportVehicleSizeClass } from './engine';
import { getVehicleSourceIdentity } from './equipmentMounts';
import { getEditorVehicleJumpMP } from './vehicleBVMovement';
import { isVehicleClanEngine } from './vehicleContractProjection';

export interface EditorVehicleSourceFacts extends IUnitTechBaseIdentity {
  readonly unitType:
    | UnitType.VEHICLE
    | UnitType.VTOL
    | UnitType.SUPPORT_VEHICLE;
  readonly tonnage: number;
  readonly motionType: GroundMotionType;
  readonly cruiseMP: number;
  readonly jumpMP?: number;
  readonly year: number;
  readonly rulesLevel?: string;
  readonly techBase: TechBase;
  readonly engineType: VehicleEngineType;
  readonly engineRating: number;
  readonly engineTechRating?: number;
  readonly armorType: ArmorTypeEnum;
  readonly armorAllocation: Readonly<Record<string, number>>;
  readonly turret: unknown;
  readonly secondaryTurret: unknown;
  readonly equipment: readonly Pick<
    IVehicleMountedEquipment,
    'equipmentId' | 'location' | 'sourceIdentity' | 'isAmmo'
  >[];
  readonly isTrailer: boolean;
  readonly transporters?: readonly string[];
  readonly extraCrewSeats?: number;
  readonly fuelTonnage?: number;
  readonly barRating: number | null;
  readonly barMaterialRating?: number;
  readonly usesBarArmor?: boolean;
  readonly armorTechRating?: number;
}

/**
 * The handlers read support BAR armor as BLK armor_type 43-51 (BAR 2-10,
 * EquipmentType T_ARMOR_BAR_*); the editor holds it as BAR flag + rating.
 */
function sourceArmorCode(facts: EditorVehicleSourceFacts): number {
  if (facts.usesBarArmor) {
    const materialBar = resolveBarMaterialRating(facts);
    return materialBar === undefined ? 0 : barArmorTypeCode(materialBar);
  }
  return encodeBlkArmorType(facts.armorType);
}

/** The handlers' BLK header text for the tech base (BLKFile type): only clan/mixed is read. */
function techBaseText(facts: EditorVehicleSourceFacts): string {
  if (facts.techBaseMode === TechBaseMode.MIXED)
    return facts.chassisTechBase === TechBase.CLAN
      ? 'Mixed (Clan Chassis)'
      : 'Mixed (IS Chassis)';
  return facts.techBase === TechBase.CLAN ? 'Clan' : 'Inner Sphere';
}

export function projectEditorVehicleSourceRuleInput(
  facts: EditorVehicleSourceFacts,
): VehicleSourceRuleInput {
  const hasTurret = facts.turret != null;
  const hasSecondaryTurret = facts.secondaryTurret != null;
  const allocation = { ...facts.armorAllocation };
  const support = facts.unitType === UnitType.SUPPORT_VEHICLE;
  const armorTechLevel = editorArmorTechLevel(facts);
  const common = {
    tonnage: facts.tonnage,
    motionType: facts.motionType,
    // The rules identify a mount as the handlers do, by its source identity
    // while the mount is unchanged (Clan CASE, ammunition bins that share a
    // launcher's catalog id); an edited or new mount by its catalog id.
    equipment: facts.equipment.map((mount) => ({
      equipmentId:
        getVehicleSourceIdentity(mount)?.sourceId ?? mount.equipmentId,
      ...(mount.isAmmo === undefined ? {} : { isAmmo: mount.isAmmo }),
      location: String(mount.location),
    })),
    movement: {
      cruiseMP: facts.cruiseMP,
      jumpMP: getEditorVehicleJumpMP(facts),
    },
    engineType: Number(encodeBlkEngine(facts.engineType)),
    engineRating: facts.engineRating,
    clanEngine: isVehicleClanEngine(facts),
    armorType: sourceArmorCode(facts),
    ...(armorTechLevel === undefined ? {} : { armorTechLevel }),
    techBase: techBaseText(facts),
    ...(facts.rulesLevel ? { rulesLevel: facts.rulesLevel } : {}),
    metadata: { year: facts.year },
    transporters: facts.transporters ?? [],
    extraCrewSeats: facts.extraCrewSeats ?? 0,
    armorByLocation: getInstalledArmorAllocation(
      allocation,
      hasTurret,
      hasSecondaryTurret,
    ),
    totalArmorPoints: getTotalVehicleArmor(
      allocation,
      hasTurret,
      hasSecondaryTurret,
    ),
    maxArmorPoints: support
      ? getSupportVehicleMaxTotalArmor(facts.motionType, facts.tonnage)
      : getTankMaxTotalArmor(facts.tonnage),
    isTrailer: facts.isTrailer,
  };
  switch (facts.unitType) {
    case UnitType.VEHICLE:
      return {
        ...common,
        unitType: UnitType.VEHICLE,
        // BLKTankFile.java:94-123: the handlers' SuperHeavy owner, not the
        // store's flag.
        isSuperheavy: isSuperHeavyTank(facts.motionType, facts.tonnage),
      };
    case UnitType.VTOL:
      return { ...common, unitType: UnitType.VTOL };
    case UnitType.SUPPORT_VEHICLE:
      return {
        ...common,
        unitType: UnitType.SUPPORT_VEHICLE,
        sizeClass: getSupportVehicleSizeClass(facts.tonnage, facts.motionType),
        ...(facts.engineTechRating !== undefined
          ? { engineTechRating: facts.engineTechRating }
          : {}),
        ...(facts.fuelTonnage !== undefined
          ? { fuelTonnage: facts.fuelTonnage }
          : {}),
        ...(facts.usesBarArmor !== undefined
          ? { usesBarArmor: facts.usesBarArmor }
          : {}),
        ...(facts.usesBarArmor ? { barRating: facts.barRating ?? 0 } : {}),
        armorTechRating: facts.armorTechRating ?? 5,
      };
  }
}
