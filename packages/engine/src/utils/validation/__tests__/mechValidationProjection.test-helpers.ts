import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { MechConfiguration } from '@/types/construction/MechConfigurationSystem';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { type UnitState } from '@/unit-editor/unitState';

export const variants: [string, Partial<UnitState>][] = [
  ['biped', {}],
  ['Tripod', { configuration: MechConfiguration.TRIPOD }],
  [
    'Drizella FrankenMek',
    {
      frankenStructure: {
        type: 'STANDARD',
        locationTonnage: {
          LEFT_ARM: 50,
          RIGHT_ARM: 50,
          LEFT_TORSO: 50,
          RIGHT_TORSO: 50,
          CENTER_TORSO: 50,
          HEAD: 50,
          LEFT_LEG: 50,
          RIGHT_LEG: 50,
        },
        typeByLocation: {
          LEFT_ARM: 'STANDARD',
          RIGHT_ARM: 'STANDARD',
          LEFT_TORSO: 'ENDO_STEEL_CLAN',
          RIGHT_TORSO: 'ENDO_STEEL_CLAN',
          CENTER_TORSO: 'ENDO_STEEL',
          HEAD: 'ENDO_STEEL',
          LEFT_LEG: 'STANDARD',
          RIGHT_LEG: 'STANDARD',
        },
      },
    },
  ],
  ['superheavy', { tonnage: 150 }],
  [
    'LAM',
    { configuration: MechConfiguration.LAM, lamType: 'Bimodal', tonnage: 55 },
  ],
  [
    'mixed armor',
    { techBaseMode: TechBaseMode.MIXED, armorType: ArmorTypeEnum.STEALTH },
  ],
];
