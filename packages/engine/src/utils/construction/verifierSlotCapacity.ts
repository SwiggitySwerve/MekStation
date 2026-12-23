import type { IBlkDocument } from '@/types/formats/BlkFormat';

import {
  parseBlkMovementMode,
  readBlkInteger,
} from '@/services/conversion/blkConstructionFields';
import { resolveBlkVehicleArmor } from '@/services/conversion/blkVehicleArmorLayout';

type SlotSource = Pick<IBlkDocument, 'unitType'> &
  Partial<
    Pick<
      IBlkDocument,
      'armor' | 'motionType' | 'tonnage' | 'trooperCount' | 'rawTags'
    >
  >;

/**
 * Sum of per-location critical slots, independent of the vehicle item budget
 * and battle armor suit capacity. MegaMek 48fcb2f64, TestEntity.java:2080–2086,
 * Entity.java:6425–6431 and MekFileParser.java:232–255.
 */
export function getBlkVerifierCriticalSlots(
  document: SlotSource,
): number | undefined {
  const { unitType, armor, motionType, tonnage } = document;
  switch (unitType) {
    // Aero.java:144,535–537,1651–1653. Each of seven locations has 100 slots.
    case 'Aero':
    case 'AeroSpaceFighter':
    case 'ConvFighter':
    case 'FixedWingSupport':
      return 6 * 100;
    case 'SmallCraft':
    case 'Dropship':
      return 5 * 100; // SmallCraft.java:407–409.
    case 'Jumpship':
    case 'SpaceStation':
    case 'Warship':
      // Jumpship.java:338–340, Warship.java:115–117. The two extra WarShip
      // locations lie beyond the inherited array and contribute zero.
      return 7 * 100;
    case 'Infantry':
      return 2 * 20; // ConvInfantry.java:244–246, Infantry.java:143,927–929.
    case 'BattleArmor': {
      // BLKBattleArmorFile.java:81–84 and BattleArmor.java:78,85,348–363,862–867.
      // The squad has 20 slots. Arrays.copyOf zero-fills after six troopers.
      const count = readBlkInteger(
        document.rawTags,
        'Trooper Count',
        document.trooperCount,
      ).value;
      return count === undefined || count < 0
        ? undefined
        : 20 + 2 * Math.min(count, 6);
    }
    default: {
      // BLKTankFile.java:86–123,181–193. Motion and tonnage identify the
      // superheavy layout only for types dispatched to the tank loader.
      const isTank = ['Tank', 'Naval', 'Hydrofoil', 'Surface'].includes(
        unitType,
      );
      if (
        isTank &&
        (!Number.isFinite(tonnage) ||
          parseBlkMovementMode(motionType) === 'NONE')
      )
        return undefined;
      if (
        !armor ||
        !resolveBlkVehicleArmor(
          unitType,
          motionType?.trim(),
          tonnage ?? 0,
          armor,
        )
      )
        return undefined;
      // Body plus the armor locations, each with 25 slots. Tank.java:172,537–542,
      // SuperHeavyTank.java:77,333–338, LargeSupportTank.java:92,284–289, VTOL.java:734–736.
      return 25 * (1 + armor.length);
    }
  }
}
