/**
 * Pinned Battle Armor introduction-year tests (`TestBattleArmor.java:1090-1092`,
 * `TestEntity.java:1471-1622`, `BLKBattleArmorFile.java:64-260`,
 * `BLKFile.java:654-742,1950-1988` at MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587).
 */

import type { IBattleArmor } from '@/types/unit/PersonnelInterfaces';

import { BlkParserService } from '@/services/conversion/BlkParserService';
import { BattleArmorUnitHandler } from '@/services/units/handlers/BattleArmorUnitHandler';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';

import {
  battleArmorIntroductionErrors,
  type BattleArmorIntroUnit,
} from '../sourceIntroduction';
import { validateBattleArmorSource } from '../validation';

const parser = new BlkParserService();
const handler = new BattleArmorUnitHandler();

function parseBattleArmorBlk(blkText: string): IBattleArmor {
  const docResult = parser.parse(blkText);
  if (!docResult.success) {
    throw new Error(`BLK parse failed: ${docResult.error.errors.join('; ')}`);
  }
  const unitResult = handler.parse(docResult.data.document);
  if (!unitResult.success) {
    throw new Error(
      `BattleArmor handler failed: ${unitResult.error.errors.join('; ')}`,
    );
  }
  return unitResult.data.unit;
}

const ELEMENTAL_ER_LASER_BLK = `
<blockversion>
1
</blockversion>
<Version>
MAM0
</Version>
<UnitType>
BattleArmor
</UnitType>
<Name>
Elemental Battle Armor
</Name>
<Model>
[ER Laser](Sqd5)
</Model>
<year>
3060
</year>
<type>
Clan Level 2
</type>
<motion_type>
Jump
</motion_type>
<cruiseMP>
1
</cruiseMP>
<jumpingMP>
3
</jumpingMP>
<armor_type>
28
</armor_type>
<armor_tech>
2
</armor_tech>
<armor>
10
</armor>
<chassis>
biped
</chassis>
<weightclass>
2
</weightclass>
<trooper count>
5
</trooper count>
<Point Equipment>
CLBAERMicroLaser:RA
CLBASRM2:Body
BA-SRM2 Ammo:Body:Shots2#
BAAPMount:LA
InfantryAssaultRifle:APM:LA
BABattleClaw:LA
</Point Equipment>
<slotless_equipment>
BAJumpJet
</slotless_equipment>
`;

const SALAMANDER_FIRE_RESISTANT_BLK = `
<blockversion>
1
</blockversion>
<Version>
MAM0
</Version>
<UnitType>
BattleArmor
</UnitType>
<Name>
Salamander Battle Armor
</Name>
<Model>
(Anti-Infantry)(Sqd5)
</Model>
<year>
3070
</year>
<type>
Clan Level 2
</type>
<motion_type>
Jump
</motion_type>
<cruiseMP>
1
</cruiseMP>
<jumpingMP>
3
</jumpingMP>
<armor_type>
35
</armor_type>
<armor_tech>
12
</armor_tech>
<armor>
8
</armor>
<chassis>
biped
</chassis>
<weightclass>
2
</weightclass>
<trooper count>
5
</trooper count>
<Point Equipment>
CLBAHeavyMG:RA
CLBAHeavyMG:LA
CLBASRM1OS:Body
BABattleClawMagnets:LA
BABattleClawMagnets:RA
Clan BA Fire Resistant:Body
Clan BA Fire Resistant:LA
Clan BA Fire Resistant:RA
Clan BA Fire Resistant:RA
Clan BA Fire Resistant:LA
</Point Equipment>
<slotless_equipment>
BAJumpJet
</slotless_equipment>
`;

const IS_STANDARD_BA_BLK = `
<blockversion>
1
</blockversion>
<Version>
MAM0
</Version>
<UnitType>
BattleArmor
</UnitType>
<Name>
IS Standard Battle Armor
</Name>
<Model>
(Basic)(Sqd4)
</Model>
<year>
3055
</year>
<type>
IS Level 2
</type>
<motion_type>
Jump
</motion_type>
<cruiseMP>
1
</cruiseMP>
<jumpingMP>
3
</jumpingMP>
<armor_type>
28
</armor_type>
<armor_tech>
1
</armor_tech>
<armor>
9
</armor>
<chassis>
biped
</chassis>
<weightclass>
2
</weightclass>
<trooper count>
4
</trooper count>
<Squad Equipment>
BABasicManipulator:LA
BABasicManipulator:RA
</Squad Equipment>
<slotless_equipment>
BAJumpJet
</slotless_equipment>
`;

function withYear(unit: IBattleArmor, year: number): IBattleArmor {
  return {
    ...unit,
    metadata: { ...unit.metadata, year },
  };
}

describe('BattleArmor source introduction-year validation (TestBattleArmor / TestEntity)', () => {
  describe('equipment threshold mutation pairs on otherwise legal units', () => {
    it('flags CLBAERMicroLaser (3050) at 3044 and accepts at 3045 while skipping ammo', () => {
      const elemental = parseBattleArmorBlk(ELEMENTAL_ER_LASER_BLK);
      expect(validateBattleArmorSource(elemental)).toEqual([]);

      const tooEarly = withYear(elemental, 3044);
      expect(validateBattleArmorSource(tooEarly)).toEqual([
        'ER Micro Laser has intro date of 3050',
      ]);

      const atMargin = withYear(elemental, 3045);
      expect(validateBattleArmorSource(atMargin)).toEqual([]);
    });

    it('evaluates BOTH techBase equipment on single-tech Clan units and respects EI/DNI exemption vs BABattleMechNIU', () => {
      const elemental = parseBattleArmorBlk(ELEMENTAL_ER_LASER_BLK);
      const withBothAndExempt: IBattleArmor = {
        ...withYear(elemental, 3059),
        equipment: [
          ...elemental.equipment,
          {
            id: 'mount-both',
            equipmentId: 'clbaheavyflamer-registry',
            unitLocation: 'Point',
            name: 'Heavy Flamer',
            location: elemental.equipment[0].location,
            isAPMount: false,
            isTurretMounted: false,
            isModular: false,
          },
          {
            id: 'mount-ei',
            equipmentId: 'EIInterface',
            unitLocation: 'Point',
            name: 'EIInterface',
            location: elemental.equipment[0].location,
            isAPMount: false,
            isTurretMounted: false,
            isModular: false,
          },
          {
            id: 'mount-dni',
            equipmentId: 'DNICockpitModification',
            unitLocation: 'Point',
            name: 'DNICockpitModification',
            location: elemental.equipment[0].location,
            isAPMount: false,
            isTurretMounted: false,
            isModular: false,
          },
        ],
      };

      expect(battleArmorIntroductionErrors(withBothAndExempt)).toEqual([
        'Heavy Flamer [BA] has intro date of 3065',
      ]);
      expect(battleArmorIntroductionErrors(withBothAndExempt, 3060)).toEqual(
        [],
      );

      // BABattleMechNIU carries F_BATTLEMEK_NIU (not F_DNI_COCKPIT_MOD) and must NOT be exempt.
      const withBaNiu: IBattleArmor = {
        ...withYear(elemental, 3049),
        equipment: [
          ...elemental.equipment,
          {
            id: 'mount-niu',
            equipmentId: 'BABattleMechNIU:Body',
            unitLocation: 'Point',
            name: 'BABattleMechNIU',
            location: elemental.equipment[0].location,
            isAPMount: false,
            isTurretMounted: false,
            isModular: false,
          },
        ],
        sourceTechnology: {
          chassisTechBase: TechBase.CLAN,
          rulesLevel: RulesLevel.EXPERIMENTAL,
          isMixedTech: true,
        },
      };
      expect(
        battleArmorIntroductionErrors(withBaNiu).some((e) =>
          e.includes('has intro date of 3055'),
        ),
      ).toBe(true);
    });
  });

  describe('armor threshold mutation pairs across BA armor codes and sides', () => {
    it('checks Clan BA Standard (Basic) code 28 at 2863 (2857 invalid / 2858 valid)', () => {
      const elemental = parseBattleArmorBlk(ELEMENTAL_ER_LASER_BLK);
      const strippedToBasic: IBattleArmor = {
        ...elemental,
        equipment: elemental.equipment.filter(
          (m) =>
            !m.equipmentId.startsWith('CLBAERMicroLaser') &&
            !m.equipmentId.startsWith('CLBASRM2'),
        ),
      };

      expect(
        validateBattleArmorSource(withYear(strippedToBasic, 2857)),
      ).toEqual(['BA Standard (Basic) armor has intro date of 2863']);
      expect(
        validateBattleArmorSource(withYear(strippedToBasic, 2858)),
      ).toEqual([]);
    });

    it('checks IS BA Standard (Basic) code 28 at 2675 (2669 invalid / 2670 valid)', () => {
      const isBa = parseBattleArmorBlk(IS_STANDARD_BA_BLK);
      expect(validateBattleArmorSource(isBa)).toEqual([]);

      expect(validateBattleArmorSource(withYear(isBa, 2669))).toEqual([
        'BA Standard (Basic) armor has intro date of 2675',
      ]);
      expect(validateBattleArmorSource(withYear(isBa, 2670))).toEqual([]);
    });

    it('checks Clan BA Fire Resistant code 35 (armor_tech=12 T_ALL_CLAN) at 3047 and deduplicates mounted armor', () => {
      const salamander = parseBattleArmorBlk(SALAMANDER_FIRE_RESISTANT_BLK);
      expect(validateBattleArmorSource(salamander)).toEqual([]);

      // Mounted armor in equipment: checked once in equipment loop (TestEntity.java:1535)
      const tooEarlyMounted = withYear(
        {
          ...salamander,
          equipment: salamander.equipment.filter((m) =>
            m.equipmentId.startsWith('Clan BA Fire Resistant'),
          ),
        },
        3041,
      );
      expect(battleArmorIntroductionErrors(tooEarlyMounted)).toEqual([
        'BA Fire Resistant has intro date of 3047',
      ]);
      expect(battleArmorIntroductionErrors(tooEarlyMounted, 3042)).toEqual([]);

      // Armor-code-only unit without mounted armor item emits "<name> armor has intro date of 3047"
      const armorCodeOnly: IBattleArmor = {
        ...withYear(salamander, 3041),
        equipment: [],
      };
      expect(battleArmorIntroductionErrors(armorCodeOnly)).toEqual([
        'BA Fire Resistant armor has intro date of 3047',
      ]);
      expect(battleArmorIntroductionErrors(armorCodeOnly, 3042)).toEqual([]);
    });

    it('checks BA Stealth (Basic) code 31 for IS (2695) and Clan (3054), Mimetic 36 (3053), Reflective 37 (3074), Reactive 38 (3075)', () => {
      const base = parseBattleArmorBlk(IS_STANDARD_BA_BLK);
      const bareIs: IBattleArmor = { ...base, equipment: [] };

      expect(
        battleArmorIntroductionErrors({
          ...withYear(bareIs, 2689),
          armorType: 31,
          sourceArmorTech: 3,
        }),
      ).toEqual(['BA Stealth (Basic) armor has intro date of 2695']);
      expect(
        battleArmorIntroductionErrors({
          ...withYear(bareIs, 2690),
          armorType: 31,
          sourceArmorTech: 3,
        }),
      ).toEqual([]);

      expect(
        battleArmorIntroductionErrors({
          ...withYear(bareIs, 3047),
          armorType: 36,
          sourceArmorTech: 1,
        }),
      ).toEqual(['BA Mimetic armor has intro date of 3053']);
      expect(
        battleArmorIntroductionErrors({
          ...withYear(bareIs, 3048),
          armorType: 36,
          sourceArmorTech: 1,
        }),
      ).toEqual([]);

      expect(
        battleArmorIntroductionErrors({
          ...withYear(bareIs, 3068),
          armorType: 37,
          sourceArmorTech: 5,
        }),
      ).toEqual([
        'BA Laser Reflective (Reflec/Glazed) armor has intro date of 3074',
      ]);
      expect(
        battleArmorIntroductionErrors({
          ...withYear(bareIs, 3069),
          armorType: 37,
          sourceArmorTech: 5,
        }),
      ).toEqual([]);

      expect(
        battleArmorIntroductionErrors({
          ...withYear(bareIs, 3069),
          armorType: 38,
          sourceArmorTech: 5,
        }),
      ).toEqual(['BA Reactive (Blazer) armor has intro date of 3075']);
      expect(
        battleArmorIntroductionErrors({
          ...withYear(bareIs, 3070),
          armorType: 38,
          sourceArmorTech: 5,
        }),
      ).toEqual([]);

      // Clan Stealth Basic (3054) with absent sourceArmorTech inheriting unit Clan side
      const bareClan: IBattleArmor = {
        ...parseBattleArmorBlk(ELEMENTAL_ER_LASER_BLK),
        equipment: [],
        armorType: 31,
        sourceArmorTech: undefined,
        nativePersonnelConstruction: undefined,
      };
      expect(battleArmorIntroductionErrors(withYear(bareClan, 3048))).toEqual([
        'BA Stealth (Basic) armor has intro date of 3054',
      ]);
      expect(battleArmorIntroductionErrors(withYear(bareClan, 3049))).toEqual(
        [],
      );
    });

    it('applies BLKFile.normalizeAllTechBaseArmor on non-mixed Clan code 28 while preserving IS armor on mixed-tech Clan BA', () => {
      const bareClan: IBattleArmor = {
        ...parseBattleArmorBlk(ELEMENTAL_ER_LASER_BLK),
        equipment: [],
        armorType: 28,
        sourceArmorTech: 1, // IS TW on non-mixed Clan BA -> normalized to Clan (2863)
        nativePersonnelConstruction: undefined,
      };
      expect(battleArmorIntroductionErrors(withYear(bareClan, 2857))).toEqual([
        'BA Standard (Basic) armor has intro date of 2863',
      ]);
      expect(battleArmorIntroductionErrors(withYear(bareClan, 2858))).toEqual(
        [],
      );

      // Mixed-tech Clan BA with IS armor_tech keeps IS armor side (2675)
      const mixedClan: IBattleArmor = {
        ...bareClan,
        sourceTechnology: {
          chassisTechBase: TechBase.CLAN,
          rulesLevel: RulesLevel.EXPERIMENTAL,
          isMixedTech: true,
        },
      };
      expect(battleArmorIntroductionErrors(withYear(mixedClan, 2670))).toEqual(
        [],
      );
      expect(battleArmorIntroductionErrors(withYear(mixedClan, 2669))).toEqual([
        'BA Standard (Basic) armor has intro date of 2675',
      ]);
    });

    it('defaults omitted <armor_type> on a native BattleArmor BLK to T_ARMOR_BA_STANDARD (28)', () => {
      const blkWithoutArmorType = ELEMENTAL_ER_LASER_BLK.replace(
        /<armor_type>\s*28\s*<\/armor_type>/,
        '',
      );
      const unit = parseBattleArmorBlk(blkWithoutArmorType);
      const bare = withYear({ ...unit, equipment: [] }, 2857);
      expect(battleArmorIntroductionErrors(bare)).toEqual([
        'BA Standard (Basic) armor has intro date of 2863',
      ]);
      expect(battleArmorIntroductionErrors(bare, 2858)).toEqual([]);
    });
  });

  describe('mixed tech, Omni, originalBuildYear, and effective validationYear override', () => {
    it('evaluates opposite-side equipment only when unit is mixed tech', () => {
      const isBa = parseBattleArmorBlk(IS_STANDARD_BA_BLK);
      const withClanLaser: IBattleArmor = {
        ...withYear(isBa, 3044),
        equipment: [
          ...isBa.equipment,
          {
            id: 'mount-cl-laser',
            equipmentId: 'CLBAERMicroLaser:RA',
            unitLocation: 'Squad',
            name: 'CLBAERMicroLaser',
            location: isBa.equipment[0].location,
            isAPMount: false,
            isTurretMounted: false,
            isModular: false,
          },
        ],
      };

      // Non-mixed IS skips Clan-only CLBAERMicroLaser (DATE_NONE)
      expect(battleArmorIntroductionErrors(withClanLaser)).toEqual([]);

      // Mixed IS chassis evaluates Clan CLBAERMicroLaser (3050)
      const mixedIs: IBattleArmor = {
        ...withClanLaser,
        sourceTechnology: {
          chassisTechBase: TechBase.INNER_SPHERE,
          rulesLevel: RulesLevel.ADVANCED,
          isMixedTech: true,
        },
      };
      expect(battleArmorIntroductionErrors(mixedIs)).toEqual([
        'ER Micro Laser has intro date of 3050',
      ]);
      expect(battleArmorIntroductionErrors(mixedIs, 3045)).toEqual([]);
    });

    it('checks Omni technology intro year when isOmni is true (IS 3052 / Clan 2849)', () => {
      const isBa = parseBattleArmorBlk(IS_STANDARD_BA_BLK);
      const omniIs: BattleArmorIntroUnit = {
        ...withYear({ ...isBa, equipment: [] }, 3046),
        isOmni: true,
      };
      expect(battleArmorIntroductionErrors(omniIs)).toEqual([
        'Omni technology has intro date of 3052',
      ]);
      expect(battleArmorIntroductionErrors(omniIs, 3047)).toEqual([]);

      const clanBa = parseBattleArmorBlk(ELEMENTAL_ER_LASER_BLK);
      const omniClan: BattleArmorIntroUnit = {
        ...withYear({ ...clanBa, equipment: [], armorType: 0 }, 2843),
        nativePersonnelConstruction: undefined,
        isOmni: true,
      };
      expect(battleArmorIntroductionErrors(omniClan)).toEqual([
        'Omni technology has intro date of 2849',
      ]);
      expect(battleArmorIntroductionErrors(omniClan, 2844)).toEqual([]);
    });

    it('honors originalBuildYear (direct and native BLK) and validationYear override semantics', () => {
      const elemental = parseBattleArmorBlk(ELEMENTAL_ER_LASER_BLK);
      const earlyUnit = withYear(elemental, 3040);

      // Direct originalBuildYear satisfies threshold at 3045, fails at 3044, ignores <= 0
      const rebuiltPass: BattleArmorIntroUnit = {
        ...earlyUnit,
        originalBuildYear: 3045,
      };
      const rebuiltFail: BattleArmorIntroUnit = {
        ...earlyUnit,
        originalBuildYear: 3044,
      };
      const rebuiltSentinel: BattleArmorIntroUnit = {
        ...earlyUnit,
        originalBuildYear: -1,
      };
      expect(validateBattleArmorSource(rebuiltPass)).toEqual([]);
      expect(validateBattleArmorSource(rebuiltFail)).toEqual([
        'ER Micro Laser has intro date of 3050',
      ]);
      expect(validateBattleArmorSource(rebuiltSentinel)).toEqual([
        'ER Micro Laser has intro date of 3050',
      ]);

      // Native BLK <originalBuildYear> tag is respected without direct property
      const blkWithOriginal = ELEMENTAL_ER_LASER_BLK.replace(
        '<year>\n3060\n</year>',
        '<year>\n3040\n</year>\n<originalBuildYear>\n3045\n</originalBuildYear>',
      );
      const nativeRebuilt = parseBattleArmorBlk(blkWithOriginal);
      expect(validateBattleArmorSource(nativeRebuilt)).toEqual([]);

      // validationYear <= 0 falls back to unit year; > 0 overrides unit year both upward and downward
      expect(validateBattleArmorSource(earlyUnit, undefined)).toEqual([
        'ER Micro Laser has intro date of 3050',
      ]);
      expect(validateBattleArmorSource(earlyUnit, -1)).toEqual([
        'ER Micro Laser has intro date of 3050',
      ]);
      expect(validateBattleArmorSource(earlyUnit, 0)).toEqual([
        'ER Micro Laser has intro date of 3050',
      ]);
      expect(validateBattleArmorSource(earlyUnit, 3045)).toEqual([]);

      // Tightening a legal 3060 unit with validationYear = 3044 rejects it
      expect(validateBattleArmorSource(elemental, 3044)).toEqual([
        'ER Micro Laser has intro date of 3050',
      ]);
      expect(validateBattleArmorSource(elemental, 3045)).toEqual([]);
    });

    it('preserves armor-cap and critical-slot checks in validateBattleArmorSource', () => {
      const elemental = parseBattleArmorBlk(ELEMENTAL_ER_LASER_BLK);
      const overArmored: IBattleArmor = {
        ...elemental,
        armorPerTrooper: 11, // Medium max is 10
      };
      const errors = validateBattleArmorSource(overArmored, 3100);
      expect(
        errors.some((e) =>
          e.includes('Armor per trooper (11) exceeds maximum'),
        ),
      ).toBe(true);
    });
  });
});
