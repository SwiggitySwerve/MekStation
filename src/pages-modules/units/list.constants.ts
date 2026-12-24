import type { Badge } from '@/components/ui';

import { WeightClass } from '@/types/enums/WeightClass';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

export const ITEMS_PER_PAGE = 36;

type UnitTypeDisplay = {
  label: string;
  badgeVariant: React.ComponentProps<typeof Badge>['variant'];
};

export const UNIT_TYPE_CONFIG: Record<string, UnitTypeDisplay> = {
  [UnitType.BATTLEMECH]: {
    label: 'BattleMech',
    badgeVariant: 'emerald',
  },
  [UnitType.OMNIMECH]: {
    label: 'OmniMech',
    badgeVariant: 'teal',
  },
  [UnitType.INDUSTRIALMECH]: {
    label: 'IndustrialMech',
    badgeVariant: 'slate',
  },
  [UnitType.PROTOMECH]: {
    label: 'ProtoMech',
    badgeVariant: 'violet',
  },
  [UnitType.VEHICLE]: {
    label: 'Vehicle',
    badgeVariant: 'amber',
  },
  [UnitType.VTOL]: { label: 'VTOL', badgeVariant: 'sky' },
  [UnitType.SUPPORT_VEHICLE]: {
    label: 'Support Vehicle',
    badgeVariant: 'slate',
  },
  [UnitType.AEROSPACE]: {
    label: 'Aerospace',
    badgeVariant: 'cyan',
  },
  [UnitType.CONVENTIONAL_FIGHTER]: {
    label: 'Conv. Fighter',
    badgeVariant: 'sky',
  },
  [UnitType.SMALL_CRAFT]: {
    label: 'Small Craft',
    badgeVariant: 'blue',
  },
  [UnitType.DROPSHIP]: {
    label: 'DropShip',
    badgeVariant: 'fuchsia',
  },
  [UnitType.JUMPSHIP]: {
    label: 'JumpShip',
    badgeVariant: 'purple',
  },
  [UnitType.WARSHIP]: {
    label: 'WarShip',
    badgeVariant: 'rose',
  },
  [UnitType.SPACE_STATION]: {
    label: 'Space Station',
    badgeVariant: 'pink',
  },
  [UnitType.INFANTRY]: {
    label: 'Infantry',
    badgeVariant: 'lime',
  },
  [UnitType.BATTLE_ARMOR]: {
    label: 'Battle Armor',
    badgeVariant: 'yellow',
  },
};

export const WEIGHT_CLASS_CONFIG: Record<
  WeightClass,
  { label: string; color: string }
> = {
  [WeightClass.ULTRALIGHT]: {
    label: 'Ultralight',
    color: 'text-text-theme-secondary',
  },
  [WeightClass.LIGHT]: { label: 'Light', color: 'text-green-400' },
  [WeightClass.MEDIUM]: { label: 'Medium', color: 'text-yellow-400' },
  [WeightClass.HEAVY]: { label: 'Heavy', color: 'text-orange-400' },
  [WeightClass.ASSAULT]: { label: 'Assault', color: 'text-red-400' },
  [WeightClass.SUPERHEAVY]: { label: 'Superheavy', color: 'text-rose-500' },
  [WeightClass.SMALL_CRAFT]: { label: 'Small Craft', color: 'text-indigo-400' },
  [WeightClass.SMALL_DROPSHIP]: {
    label: 'Small DropShip',
    color: 'text-fuchsia-400',
  },
  [WeightClass.MEDIUM_DROPSHIP]: {
    label: 'Medium DropShip',
    color: 'text-fuchsia-400',
  },
  [WeightClass.LARGE_DROPSHIP]: {
    label: 'Large DropShip',
    color: 'text-fuchsia-400',
  },
  [WeightClass.SMALL_CAPITAL]: {
    label: 'Small Capital Ship',
    color: 'text-purple-400',
  },
  [WeightClass.LARGE_CAPITAL]: {
    label: 'Large Capital Ship',
    color: 'text-purple-400',
  },
  [WeightClass.SMALL_SUPPORT]: {
    label: 'Small Support Vehicle',
    color: 'text-green-400',
  },
  [WeightClass.MEDIUM_SUPPORT]: {
    label: 'Medium Support Vehicle',
    color: 'text-yellow-400',
  },
  [WeightClass.LARGE_SUPPORT]: {
    label: 'Large Support Vehicle',
    color: 'text-orange-400',
  },
};

export function getUnitTypeDisplay(unitType: string): UnitTypeDisplay {
  return (
    UNIT_TYPE_CONFIG[unitType] || { label: unitType, badgeVariant: 'slate' }
  );
}

export function getWeightClassDisplay(weightClass: WeightClass): {
  label: string;
  color: string;
} {
  return (
    WEIGHT_CLASS_CONFIG[weightClass] || {
      label: weightClass,
      color: 'text-text-theme-secondary',
    }
  );
}
