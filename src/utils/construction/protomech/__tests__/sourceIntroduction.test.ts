/**
 * Pinned ProtoMek introduction-year tests (`TestProtoMek.java:271-273`,
 * `TestEntity.java:1471-1622`, `BLKProtoMekFile.java:93-95,123-133,143-248`,
 * `BLKFile.java:654-742,1950-1988` at MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587).
 */

import type { IProtoMech } from '@/types/unit/PersonnelInterfaces';

import { BlkParserService } from '@/services/conversion/BlkParserService';
import { ProtoMechUnitHandler } from '@/services/units/handlers/ProtoMechUnitHandler';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';

import {
  protoIntroductionErrors,
  type ProtoIntroUnit,
} from '../sourceIntroduction';

const parser = new BlkParserService();
const handler = new ProtoMechUnitHandler();

function parseProtoBlk(blkText: string): IProtoMech {
  const docResult = parser.parse(blkText);
  if (!docResult.success) {
    throw new Error(`BLK parse failed: ${docResult.error.errors.join('; ')}`);
  }
  const unitResult = handler.parse(docResult.data.document);
  if (!unitResult.success) {
    throw new Error(
      `ProtoMech handler failed: ${unitResult.error.errors.join('; ')}`,
    );
  }
  return unitResult.data.unit;
}

const SATYR_3_BLK = `
<blockversion>
1
</blockversion>
<Version>
MAM0
</Version>
<UnitType>
ProtoMek
</UnitType>
<Name>
Satyr
</Name>
<Model>
3
</Model>
<year>
3065
</year>
<type>
Clan Level 2
</type>
<motion_type>
Biped
</motion_type>
<cruiseMP>
7
</cruiseMP>
<jumpingMP>
5
</jumpingMP>
<interface_cockpit>
false
</interface_cockpit>
<engine_type>
0
</engine_type>
<clan_engine>
false
</clan_engine>
<armor_type>
42
</armor_type>
<armor_tech_level>
2
</armor_tech_level>
<armor>
2
5
1
1
4
</armor>
<tonnage>
4.0
</tonnage>
<Body Equipment>
Clan Streak SRM 2 Ammo (10)
ProtoMechJumpJet
ProtoMechJumpJet
ProtoMechJumpJet
ProtoMechJumpJet
ProtoMechJumpJet
EIInterface
</Body Equipment>
<Head Equipment>
</Head Equipment>
<Torso Equipment>
CLStreakSRM2
</Torso Equipment>
<Right Arm Equipment>
</Right Arm Equipment>
<Left Arm Equipment>
</Left Arm Equipment>
<Legs Equipment>
</Legs Equipment>
`;

const BASILISK_EDP_BLK = `
<blockversion>
1
</blockversion>
<Version>
MAM0
</Version>
<UnitType>
ProtoMek
</UnitType>
<Name>
Basilisk ProtoMech (Quad)
</Name>
<Model>
</Model>
<year>
3072
</year>
<type>
Clan Level 4
</type>
<motion_type>
Quad
</motion_type>
<cruiseMP>
5
</cruiseMP>
<jumpingMP>
0
</jumpingMP>
<interface_cockpit>
false
</interface_cockpit>
<engine_type>
0
</engine_type>
<clan_engine>
false
</clan_engine>
<armor_type>
18
</armor_type>
<armor_tech_level>
8
</armor_tech_level>
<armor>
5
14
0
0
13
</armor>
<tonnage>
10.0
</tonnage>
<Body Equipment>
Clan Ammo SRM-4 (10)
EIInterface
</Body Equipment>
<Head Equipment>
</Head Equipment>
<Torso Equipment>
CLSRM4
ProtoQuadMeleeSystem
Clan Electric Discharge ProtoMech
</Torso Equipment>
<Right Arm Equipment>
</Right Arm Equipment>
<Left Arm Equipment>
</Left Arm Equipment>
<Legs Equipment>
</Legs Equipment>
`;

function withYear(unit: IProtoMech, year: number): IProtoMech {
  return {
    ...unit,
    metadata: { ...unit.metadata, year },
  };
}

describe('ProtoMek source introduction-year validation (TestProtoMek / TestEntity)', () => {
  describe('Satyr 3 baseline & threshold mutation pairs (equipment + Standard ProtoMech armor)', () => {
    it('passes legal Satyr 3 at 3065 and at exact margin 3045, fails at 3044, and excludes EIInterface and ammo', () => {
      const satyr = parseProtoBlk(SATYR_3_BLK);
      expect(satyr.isValid).toBe(true);
      expect(protoIntroductionErrors(satyr)).toEqual([]);

      // Exact margin boundary for ProtoMechJumpJet (3050) and Standard ProtoMech armor (3050)
      expect(protoIntroductionErrors(withYear(satyr, 3045))).toEqual([]);
      expect(protoIntroductionErrors(withYear(satyr, 3044))).toEqual([
        'Jump Jet has intro date of 3050',
        'Standard ProtoMech armor has intro date of 3050',
      ]);

      // Far earlier year still exempts built-in EIInterface (3040) and excludes Streak SRM 2 Ammo
      const earlyErrors = protoIntroductionErrors(withYear(satyr, 2800));
      expect(earlyErrors).toContain('Jump Jet has intro date of 3050');
      expect(earlyErrors).toContain(
        'Standard ProtoMech armor has intro date of 3050',
      );
      expect(earlyErrors.some((e) => e.includes('Streak SRM 2'))).toBe(true);
      expect(earlyErrors.some((e) => /EI|Enhanced Imaging/i.test(e))).toBe(
        false,
      );
      expect(earlyErrors.some((e) => /Ammo/i.test(e))).toBe(false);
    });

    it('maps omitted or 0 armorType to Standard ProtoMech (42 -> 3050) per BLKProtoMekFile.java:123-131', () => {
      const satyr = parseProtoBlk(SATYR_3_BLK);
      const noEquip = { ...withYear(satyr, 3044), equipment: [] };

      expect(
        protoIntroductionErrors({ ...noEquip, armorType: undefined }),
      ).toEqual(['Standard ProtoMech armor has intro date of 3050']);
      expect(protoIntroductionErrors({ ...noEquip, armorType: 0 })).toEqual([
        'Standard ProtoMech armor has intro date of 3050',
      ]);
      expect(
        protoIntroductionErrors({ ...noEquip, armorType: undefined }, 3045),
      ).toEqual([]);
    });
  });

  describe('EDP armor (18 -> 3066) and equipment/armor deduplication', () => {
    it('flags mounted EDP armor once at 3060 and passes at 3061 (no duplicate armor line)', () => {
      const basilisk = parseProtoBlk(BASILISK_EDP_BLK);
      expect(basilisk.isValid).toBe(true);
      expect(protoIntroductionErrors(basilisk)).toEqual([]);

      expect(protoIntroductionErrors(withYear(basilisk, 3060))).toEqual([
        'Electric Discharge ProtoMech has intro date of 3066',
      ]);
      expect(protoIntroductionErrors(withYear(basilisk, 3061))).toEqual([]);
    });

    it('flags armor-code-only EDP armor (18) without mounted equipment at 3060 and passes at 3061', () => {
      const basilisk = parseProtoBlk(BASILISK_EDP_BLK);
      const armorOnly: IProtoMech = {
        ...withYear(basilisk, 3060),
        equipment: [],
      };
      expect(protoIntroductionErrors(armorOnly)).toEqual([
        'Electric Discharge ProtoMech armor has intro date of 3066',
      ]);
      expect(protoIntroductionErrors(armorOnly, 3061)).toEqual([]);
    });
  });

  describe('Fusion engine, mixed tech, Omni, originalBuildYear, and validationYear override', () => {
    it('checks ProtoMek Fusion engine (2100) at 2094 vs 2095 (BLKProtoMekFile.java:93-95)', () => {
      const satyr = parseProtoBlk(SATYR_3_BLK);
      const errorsAt2094 = protoIntroductionErrors(satyr, 2094);
      const errorsAt2095 = protoIntroductionErrors(satyr, 2095);

      expect(errorsAt2094).toContain('45 Fusion has intro date of 2100');
      expect(errorsAt2095).not.toContain('45 Fusion has intro date of 2100');
    });

    it('evaluates opposite-side IS equipment only when ProtoMek is mixed tech', () => {
      const satyr = parseProtoBlk(SATYR_3_BLK);
      const withIsEquip: IProtoMech = {
        ...withYear(satyr, 3055),
        equipment: [
          ...satyr.equipment,
          {
            id: 'mount-is-er',
            equipmentId: 'ISChaffPod',
            name: 'ISChaffPod',
            location: satyr.equipment[0].location,
          },
        ],
      };

      // Non-mixed Clan skips IS-only ISChaffPod (DATE_NONE)
      expect(protoIntroductionErrors(withIsEquip)).toEqual([]);

      // Mixed Clan evaluates ISChaffPod (3069): fails at 3063, passes at 3064
      const mixedProto: IProtoMech = {
        ...withIsEquip,
        sourceTechnology: {
          chassisTechBase: TechBase.CLAN,
          rulesLevel: RulesLevel.EXPERIMENTAL,
          isMixedTech: true,
        },
      };
      expect(protoIntroductionErrors(mixedProto, 3063)).toEqual([
        'Chaff Pod has intro date of 3069',
      ]);
      expect(protoIntroductionErrors(mixedProto, 3064)).toEqual([]);
    });

    it('checks Omni technology intro year (Clan 2849) when isOmni is true', () => {
      const satyr = parseProtoBlk(SATYR_3_BLK);
      const omniProto: ProtoIntroUnit = {
        ...satyr,
        isOmni: true,
      };
      expect(protoIntroductionErrors(omniProto, 2843)).toContain(
        'Omni technology has intro date of 2849',
      );
      expect(protoIntroductionErrors(omniProto, 2844)).not.toContain(
        'Omni technology has intro date of 2849',
      );
    });

    it('honors originalBuildYear and effective validationYear override semantics', () => {
      const satyr = parseProtoBlk(SATYR_3_BLK);
      const earlySatyr = withYear(satyr, 3040);

      // originalBuildYear
      const rebuiltPass: ProtoIntroUnit = {
        ...earlySatyr,
        originalBuildYear: 3045,
      };
      const rebuiltFail: ProtoIntroUnit = {
        ...earlySatyr,
        originalBuildYear: 3044,
      };
      const rebuiltSentinel: ProtoIntroUnit = {
        ...earlySatyr,
        originalBuildYear: 0,
      };
      expect(protoIntroductionErrors(rebuiltPass)).toEqual([]);
      expect(protoIntroductionErrors(rebuiltFail)).toEqual([
        'Jump Jet has intro date of 3050',
        'Standard ProtoMech armor has intro date of 3050',
      ]);
      expect(protoIntroductionErrors(rebuiltSentinel)).toEqual([
        'Jump Jet has intro date of 3050',
        'Standard ProtoMech armor has intro date of 3050',
      ]);

      // validationYear <= 0 falls back to unit year; > 0 overrides unit year upward and downward
      expect(protoIntroductionErrors(earlySatyr, undefined)).toEqual([
        'Jump Jet has intro date of 3050',
        'Standard ProtoMech armor has intro date of 3050',
      ]);
      expect(protoIntroductionErrors(earlySatyr, -1)).toEqual([
        'Jump Jet has intro date of 3050',
        'Standard ProtoMech armor has intro date of 3050',
      ]);
      expect(protoIntroductionErrors(earlySatyr, 0)).toEqual([
        'Jump Jet has intro date of 3050',
        'Standard ProtoMech armor has intro date of 3050',
      ]);
      expect(protoIntroductionErrors(earlySatyr, 3045)).toEqual([]);

      // Tightening a legal 3065 Satyr 3 via validationYear = 3044 rejects it
      expect(protoIntroductionErrors(satyr, 3044)).toEqual([
        'Jump Jet has intro date of 3050',
        'Standard ProtoMech armor has intro date of 3050',
      ]);
      expect(protoIntroductionErrors(satyr, 3045)).toEqual([]);
    });
  });
});
