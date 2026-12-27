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

const WEIGHT_CLASS_COLORS: Record<WeightClass, string> = {
  [WeightClass.ULTRALIGHT]: 'text-text-theme-secondary',
  [WeightClass.LIGHT]: 'text-green-400',
  [WeightClass.MEDIUM]: 'text-yellow-400',
  [WeightClass.HEAVY]: 'text-orange-400',
  [WeightClass.ASSAULT]: 'text-red-400',
  [WeightClass.SUPERHEAVY]: 'text-rose-500',
  [WeightClass.SMALL_CRAFT]: 'text-indigo-400',
  [WeightClass.SMALL_DROPSHIP]: 'text-fuchsia-400',
  [WeightClass.MEDIUM_DROPSHIP]: 'text-fuchsia-400',
  [WeightClass.LARGE_DROPSHIP]: 'text-fuchsia-400',
  [WeightClass.SMALL_CAPITAL]: 'text-purple-400',
  [WeightClass.LARGE_CAPITAL]: 'text-purple-400',
  [WeightClass.SMALL_SUPPORT]: 'text-green-400',
  [WeightClass.MEDIUM_SUPPORT]: 'text-yellow-400',
  [WeightClass.LARGE_SUPPORT]: 'text-orange-400',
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
  return {
    label: weightClass === WeightClass.SUPERHEAVY ? 'Superheavy' : weightClass,
    color: WEIGHT_CLASS_COLORS[weightClass] || 'text-text-theme-secondary',
  };
}
