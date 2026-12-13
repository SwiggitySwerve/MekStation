import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { BlkParserService } from '@/services/conversion/BlkParserService';

import { computeInfantrySourceConstruction } from '../sourceWeight';

const parser = new BlkParserService();

function parseBlk(content: string): IBlkDocument {
  const result = parser.parse(content);
  if (!result.success) {
    throw new Error(`BLK parse failed: ${result.error.errors.join('; ')}`);
  }
  return result.data.document;
}

describe('computeInfantrySourceConstruction (pinned MegaMek 48fcb2f64)', () => {
  // ConvInfantry.java:2052-2067, TestInfantry.java:648-663 and
  // TAGWeapon.java:55 classify by native WeaponType, independent of BV category.
  it('includes a native field weapon catalogued as electronics', () => {
    const result = computeInfantrySourceConstruction({
      unitType: 'Infantry',
      type: 'IS Level 3',
      rawTags: {
        squad_size: '5',
        squadn: '2',
        motion_type: 'Leg',
        'Field Guns Equipment': ['ISTAG'],
      },
    });
    expect(result).toMatchObject({
      available: true,
      terms: { 'fieldWeapon.0': 1 },
      weightRounded: 2,
    });
  });

  // BuildingBlock.java:148,184,245–291. Raw tags take precedence over
  // numeric prefixes accepted by the permissive editor parser.
  it('reads mixed-case tags and reports unknown mounts', () => {
    const rawTags = {
      SQUAD_SIZE: '+2',
      SquadN: '5',
      Motion_Type: 'Leg',
      Specialization: '512',
    };
    const source = { unitType: 'Infantry', rawTags };
    expect(computeInfantrySourceConstruction(source)).toMatchObject({
      available: true,
      weightRounded: 1.5,
      terms: { 'trooper.paratroops': 0.5 },
    });
    expect(
      computeInfantrySourceConstruction({
        ...source,
        rawTags: { ...rawTags, 'FIELD GUNS equipment': 'UnknownFieldItem' },
      }),
    ).toMatchObject({ available: false, unresolved: ['UnknownFieldItem'] });
    expect(
      computeInfantrySourceConstruction({
        ...source,
        squadSize: 2,
        rawTags: { ...rawTags, SQUAD_SIZE: '2abc' },
      }),
    ).toMatchObject({ available: false });
  });

  it('does not treat prototype field names or integers outside the Java range as valid inputs', () => {
    const source = {
      unitType: 'Infantry',
      squadSize: 1,
      squadn: 1,
      rawTags: {},
    };
    expect(
      computeInfantrySourceConstruction({
        ...source,
        motionType: 'constructor',
      }),
    ).toMatchObject({ available: false });
    expect(
      computeInfantrySourceConstruction({
        ...source,
        motionType: 'Leg',
        rawTags: { specialization: '2147483648' },
      }),
    ).toMatchObject({ available: false });
  });

  describe('real pinned mm-data representative cases (50f7efef0c9f775b0258f8283525ed4f906e1985)', () => {
    it('computes foot (Leg) platoon mass and quantities (Clan Heavy Foot Infantry Ebon Keshik Point)', () => {
      const doc = parseBlk(`
<UnitType>
Infantry
</UnitType>
<Name>
Clan Heavy Foot Infantry
</Name>
<Model>
Ebon Keshik Point
</Model>
<year>
2875
</year>
<type>
Clan Level 3
</type>
<motion_type>
Leg
</motion_type>
<Troopers Equipment>
Clan Armor Kit (All)
</Troopers Equipment>
<Field Guns Equipment>
</Field Guns Equipment>
<squad_size>
5
</squad_size>
<squadn>
1
</squadn>
<Primary>
Laser Rifle (Mauser IIC IAS)
</Primary>
`);

      const result = computeInfantrySourceConstruction(doc);
      expect(result.available).toBe(true);
      if (!result.available) return;

      expect(result.weightExact).toBeCloseTo(0.425, 12);
      expect(result.weightRounded).toBe(0.5);
      expect(result.weightDesign).toBe(0.5);
      expect(result.armorPoints).toBe(0);
      expect(result.terms).toEqual({
        'trooper.base': 5 * 0.085,
      });
    });

    it('computes motorized platoon with multiple field guns and ammo bins (AFFS Motorized AC10 3067+)', () => {
      const doc = parseBlk(`
<UnitType>
Infantry
</UnitType>
<Name>
Field Gun Platoon (AFFS)
</Name>
<Model>
(Motorized AC10 3067+)
</Model>
<year>
3067
</year>
<type>
IS Level 3
</type>
<motion_type>
Motorized
</motion_type>
<Troopers Equipment>
Fed Suns Infantry Kit (3067+)
</Troopers Equipment>
<Field Guns Equipment>
Autocannon/10
IS Ammo AC/10
Autocannon/10
IS Ammo AC/10
</Field Guns Equipment>
<squad_size>
7
</squad_size>
<squadn>
4
</squadn>
<Primary>
Rifle (Federated Long)
</Primary>
`);

      const result = computeInfantrySourceConstruction(doc);
      expect(result.available).toBe(true);
      if (!result.available) return;

      expect(result.weightExact).toBeCloseTo(31.46, 12);
      expect(result.weightRounded).toBe(31.5);
      expect(result.weightDesign).toBe(31.5);
      expect(result.armorPoints).toBe(0);
      expect(result.terms).toEqual({
        'trooper.base': 28 * 0.195,
        'fieldWeapon.0': 12,
        'fieldWeapon.1': 12,
        'ammo.0': 1,
        'ammo.1': 1,
      });
    });

    it('computes wheeled mechanized platoon with field artillery (Mechanized Field Artillery 71st Mechanized)', () => {
      const doc = parseBlk(`
<UnitType>
Infantry
</UnitType>
<Name>
Mechanized Field Artillery
</Name>
<Model>
71st Mechanized
</Model>
<year>
2500
</year>
<type>
IS Level 3
</type>
<motion_type>
Wheeled
</motion_type>
<Troopers Equipment>
Draconis Combine Infantry Kit
</Troopers Equipment>
<Field Guns Equipment>
ISThumper
ISThumperAmmo
</Field Guns Equipment>
<squad_size>
6
</squad_size>
<squadn>
4
</squadn>
<Primary>
Rifle (TK Assault)
</Primary>
`);

      const result = computeInfantrySourceConstruction(doc);
      expect(result.available).toBe(true);
      if (!result.available) return;

      expect(result.weightExact).toBe(40);
      expect(result.weightRounded).toBe(40);
      expect(result.weightDesign).toBe(40);
      expect(result.armorPoints).toBe(0);
      expect(result.terms).toEqual({
        'trooper.base': 24,
        'fieldWeapon.0': 15,
        'ammo.0': 1,
      });
    });

    it('counts multi-bit COMBAT_ENGINEERS specialization once (AFFS Tracked Combat Engineers 3067+)', () => {
      const doc = parseBlk(`
<UnitType>
Infantry
</UnitType>
<Name>
Mechanized Tracked Platoon (AFFS)
</Name>
<Model>
(Combat Engineers 3067+)
</Model>
<year>
3067
</year>
<type>
IS Level 3
</type>
<motion_type>
Tracked
</motion_type>
<Troopers Equipment>
Vibro-Shovel
Vibro-Shovel
Vibro-Shovel
Fed Suns Infantry Kit (3067+)
Infantry Bridge Kit
</Troopers Equipment>
<Field Guns Equipment>
</Field Guns Equipment>
<squad_size>
7
</squad_size>
<squadn>
2
</squadn>
<Primary>
Submachine Gun
</Primary>
<specialization>
33
</specialization>
`);

      const result = computeInfantrySourceConstruction(doc);
      expect(result.available).toBe(true);
      if (!result.available) return;

      expect(result.weightExact).toBeCloseTo(15.4, 12);
      expect(result.weightRounded).toBe(15.5);
      expect(result.weightDesign).toBe(15.5);
      expect(result.armorPoints).toBe(0);
      expect(result.terms).toEqual({
        'trooper.base': 14,
        'trooper.combatEngineers': 14 * 0.1,
      });
    });

    it('computes jump infantry with AntiMekGear in Troopers Equipment (Anti-Mech Jump Infantry Third Ueda)', () => {
      const doc = parseBlk(`
<UnitType>
Infantry
</UnitType>
<Name>
Anti-'Mech Jump Infantry
</Name>
<Model>
Third Ueda Infantry
</Model>
<year>
2600
</year>
<type>
IS Level 2
</type>
<motion_type>
Jump
</motion_type>
<Troopers Equipment>
Free Rasalhague Republic Infantry Kit
AntiMekGear
</Troopers Equipment>
<Field Guns Equipment>
</Field Guns Equipment>
<squad_size>
7
</squad_size>
<squadn>
3
</squadn>
<Primary>
Laser Rifle (Blazer)
</Primary>
`);

      const result = computeInfantrySourceConstruction(doc);
      expect(result.available).toBe(true);
      if (!result.available) return;

      expect(result.weightExact).toBeCloseTo(3.78, 12);
      expect(result.weightRounded).toBe(4);
      expect(result.weightDesign).toBe(4);
      expect(result.armorPoints).toBe(0);
      expect(result.terms).toEqual({
        'trooper.base': 21 * 0.165,
        'trooper.antiMekGear': 21 * 0.015,
      });
    });

    it('computes paratrooper specialization weight (SpecOps Paratrooper MI6 Extraction Team)', () => {
      const doc = parseBlk(`
<UnitType>
Infantry
</UnitType>
<Name>
SpecOps Paratrooper
</Name>
<Model>
MI6 Extraction Team
</Model>
<year>
3064
</year>
<type>
IS Level 3
</type>
<motion_type>
Leg
</motion_type>
<Troopers Equipment>
Sneak Suit (Camo/IR/ECM)
</Troopers Equipment>
<squad_size>
7
</squad_size>
<squadn>
3
</squadn>
<Primary>
InfantryFederatedBarrettM42B
</Primary>
<specialization>
512
</specialization>
`);

      const result = computeInfantrySourceConstruction(doc);
      expect(result.available).toBe(true);
      if (!result.available) return;

      expect(result.weightExact).toBeCloseTo(2.835, 12);
      expect(result.weightRounded).toBe(3);
      expect(result.weightDesign).toBe(3);
      expect(result.terms).toEqual({
        'trooper.base': 21 * 0.085,
        'trooper.paratroops': 21 * 0.05,
      });
    });

    it('computes paramedic specialization weight (Foot Squad (Medic))', () => {
      const doc = parseBlk(`
<UnitType>
Infantry
</UnitType>
<Name>
Foot Squad
</Name>
<Model>
(Medic)
</Model>
<year>
2500
</year>
<type>
IS Level 3
</type>
<motion_type>
Leg
</motion_type>
<Troopers Equipment>
Generic Infantry Kit
</Troopers Equipment>
<squad_size>
7
</squad_size>
<squadn>
1
</squadn>
<Primary>
Rifle (Federated Long)
</Primary>
<specialization>
256
</specialization>
`);

      const result = computeInfantrySourceConstruction(doc);
      expect(result.available).toBe(true);
      if (!result.available) return;

      expect(result.weightExact).toBeCloseTo(0.945, 12);
      expect(result.weightRounded).toBe(1);
      expect(result.weightDesign).toBe(1);
      expect(result.terms).toEqual({
        'trooper.base': 7 * 0.085,
        'trooper.paramedics': 7 * 0.05,
      });
    });

    it('computes Microcopter (VTOL), Motorized SCUBA (INF_UMU > 1), and Submarine weights', () => {
      const microcopter = computeInfantrySourceConstruction(
        parseBlk(`
<UnitType>
Infantry
</UnitType>
<Name>
VTOL Infantry
</Name>
<Model>
Hachiman Taro Enterprise Extraction Force
</Model>
<year>
3045
</year>
<type>
IS Level 4
</type>
<motion_type>
Microcopter
</motion_type>
<squad_size>
4
</squad_size>
<squadn>
4
</squadn>
<Primary>
InfantryAssaultRifle
</Primary>
`),
      );
      expect(microcopter.available).toBe(true);
      if (microcopter.available) {
        expect(microcopter.weightExact).toBeCloseTo(30.4, 12);
        expect(microcopter.weightRounded).toBe(30.5);
        expect(microcopter.weightDesign).toBe(30.5);
        expect(microcopter.terms).toEqual({ 'trooper.base': 16 * 1.9 });
      }

      const motorizedScuba = computeInfantrySourceConstruction(
        parseBlk(`
<UnitType>
Infantry
</UnitType>
<Name>
Frogmen
</Name>
<Model>
Blue Water Marine Response Teams (Frogmen)
</Model>
<year>
2500
</year>
<type>
IS Level 3
</type>
<motion_type>
Motorized SCUBA
</motion_type>
<squad_size>
6
</squad_size>
<squadn>
2
</squadn>
<Primary>
InfantryFederatedBarrettM61A
</Primary>
<specialization>
4096
</specialization>
`),
      );
      expect(motorizedScuba.available).toBe(true);
      if (motorizedScuba.available) {
        expect(motorizedScuba.weightExact).toBeCloseTo(3.54, 12);
        expect(motorizedScuba.weightRounded).toBe(4);
        expect(motorizedScuba.weightDesign).toBe(4);
        expect(motorizedScuba.terms).toEqual({ 'trooper.base': 12 * 0.295 });
      }

      const submarine = computeInfantrySourceConstruction(
        parseBlk(`
<UnitType>
Infantry
</UnitType>
<Name>
Submersible Mechanized Infantry
</Name>
<Model>
Kraken Unleashed - The Mermen
</Model>
<year>
2600
</year>
<type>
IS Level 2
</type>
<motion_type>
Submarine
</motion_type>
<squad_size>
5
</squad_size>
<squadn>
4
</squadn>
<Primary>
Gyroslug Rifle
</Primary>
<specialization>
4096
</specialization>
`),
      );
      expect(submarine.available).toBe(true);
      if (submarine.available) {
        expect(submarine.weightExact).toBeCloseTo(18, 12);
        expect(submarine.weightRounded).toBe(18);
        expect(submarine.weightDesign).toBe(18);
        expect(submarine.terms).toEqual({ 'trooper.base': 20 * 0.9 });
      }
    });

    it('computes beast-mounted LARGE, VERY_LARGE, and MONSTROUS platoons without adding non-mounted terms', () => {
      // LARGE (troopsPerCreature = 1): Beast:Branth, 7x1
      const branth = computeInfantrySourceConstruction(
        parseBlk(`
<UnitType>
Infantry
</UnitType>
<Name>
Beast Infantry
</Name>
<Model>
(Aerial)
</Model>
<year>
2300
</year>
<type>
IS Level 3
</type>
<motion_type>
Beast:Branth
</motion_type>
<squad_size>
7
</squad_size>
<squadn>
1
</squadn>
<Primary>
Elephant Gun
</Primary>
`),
      );
      expect(branth.available).toBe(true);
      if (branth.available) {
        expect(branth.weightExact).toBeCloseTo((0.72 + 0.2) * 7, 12);
        expect(branth.weightRounded).toBe(6.5);
        expect(branth.weightDesign).toBe(6.5);
        expect(branth.armorPoints).toBe(0);
        expect(branth.terms).toEqual({
          'mount.weight': 0.72 * 7,
          'mount.trooperGear': 0.2 * 7,
        });
      }

      // VERY_LARGE (troopsPerCreature = 2): Beast:Elephant, 2x5, has AntiMekGear which is ignored when mounted
      const elephant = computeInfantrySourceConstruction(
        parseBlk(`
<UnitType>
Infantry
</UnitType>
<Name>
Beast Infantry (Elephant)
</Name>
<Model>
(Auto-Rifle/MG)
</Model>
<year>
2000
</year>
<type>
IS Level 3
</type>
<motion_type>
Beast:Elephant
</motion_type>
<Troopers Equipment>
Clothing, Fatigues/Civilian/Non-Armored
AntiMekGear
</Troopers Equipment>
<squad_size>
2
</squad_size>
<squadn>
5
</squadn>
<Primary>
InfantryAssaultRifle
</Primary>
`),
      );
      expect(elephant.available).toBe(true);
      if (elephant.available) {
        expect(elephant.weightExact).toBeCloseTo(32, 12);
        expect(elephant.weightRounded).toBe(32);
        expect(elephant.weightDesign).toBe(32);
        expect(elephant.terms).toEqual({
          'mount.weight': 6.0 * 5,
          'mount.trooperGear': 0.2 * 2 * 5,
        });
      }

      // MONSTROUS (troopsPerCreature = 4): Beast:Hipposaur, 2x4
      const hipposaur = computeInfantrySourceConstruction(
        parseBlk(`
<UnitType>
Infantry
</UnitType>
<Name>
Beast Infantry (Hipposaur)
</Name>
<Model>
(Auto-Rifle/Auto-Cannon)
</Model>
<year>
3050
</year>
<type>
IS Level 3
</type>
<motion_type>
Beast:Hipposaur
</motion_type>
<squad_size>
2
</squad_size>
<squadn>
4
</squadn>
<Primary>
InfantryAssaultRifle
</Primary>
`),
      );
      expect(hipposaur.available).toBe(true);
      if (hipposaur.available) {
        expect(hipposaur.weightExact).toBeCloseTo((35.5 + 0.2 * 2) * 4, 12);
        expect(hipposaur.weightRounded).toBe(144);
        expect(hipposaur.weightDesign).toBe(144);
        expect(hipposaur.terms).toEqual({
          'mount.weight': 35.5 * 4,
          'mount.trooperGear': 0.2 * 2 * 4,
        });
      }
    });
  });

  describe('pinned Java rule boundaries (TestInfantry.java, TestEntity.java, BLKInfantryFile.java)', () => {
    it('keeps weightDesign (TestInfantry.getWeight) distinct from weightRounded (TestEntity.calculateWeight) at IEEE-754 half-ton boundary', () => {
      // 10 Leg troopers + Paratroops (512) + AntiMekGear:
      // multiplier = 0.085 + 0.05 + 0.015 = 0.15000000000000002 in IEEE-754
      // weightExact = 10 * multiplier = 1.5000000000000002
      // TestEntity.calculateWeight rounds to KILO (1.5) before HALF_TON ceil -> 1.5
      // TestInfantry.getWeight applies HALF_TON ceil directly -> 2.0
      const doc = parseBlk(`
<UnitType>
Infantry
</UnitType>
<Name>
Boundary Paratroopers
</Name>
<Model>
Test
</Model>
<year>
3050
</year>
<type>
IS Level 3
</type>
<motion_type>
Leg
</motion_type>
<Troopers Equipment>
AntiMekGear
</Troopers Equipment>
<squad_size>
5
</squad_size>
<squadn>
2
</squadn>
<Primary>
InfantryAssaultRifle
</Primary>
<specialization>
512
</specialization>
`);

      const result = computeInfantrySourceConstruction(doc);
      expect(result.available).toBe(true);
      if (!result.available) return;

      expect(result.weightExact).toBe(10 * (0.085 + 0.05 + 0.015));
      expect(result.weightRounded).toBe(1.5);
      expect(result.weightDesign).toBe(2);
    });

    it('distinguishes Microlite (1.4 t) from Microcopter (1.9 t) and SCUBA (0.135 t) from Motorized SCUBA (0.295 t)', () => {
      const microlite = computeInfantrySourceConstruction(
        parseBlk(`
<UnitType>
Infantry
</UnitType>
<Name>
Microlite Squad
</Name>
<Model>
Test
</Model>
<year>
3050
</year>
<type>
IS Level 3
</type>
<motion_type>
Microlite
</motion_type>
<squad_size>
2
</squad_size>
<squadn>
4
</squadn>
<Primary>
InfantryAssaultRifle
</Primary>
`),
      );
      expect(microlite.available).toBe(true);
      if (microlite.available) {
        expect(microlite.weightExact).toBeCloseTo(8 * 1.4, 12);
        expect(microlite.weightRounded).toBe(11.5);
        expect(microlite.terms).toEqual({ 'trooper.base': 8 * 1.4 });
      }

      const scuba = computeInfantrySourceConstruction(
        parseBlk(`
<UnitType>
Infantry
</UnitType>
<Name>
SCUBA Squad
</Name>
<Model>
Test
</Model>
<year>
3050
</year>
<type>
IS Level 3
</type>
<motion_type>
SCUBA
</motion_type>
<squad_size>
5
</squad_size>
<squadn>
2
</squadn>
<Primary>
InfantryAssaultRifle
</Primary>
`),
      );
      expect(scuba.available).toBe(true);
      if (scuba.available) {
        expect(scuba.weightExact).toBeCloseTo(10 * 0.135, 12);
        expect(scuba.weightRounded).toBe(1.5);
        expect(scuba.terms).toEqual({ 'trooper.base': 10 * 0.135 });
      }
    });

    it('handles legacy <antimek> tag (skill != 8 adds Anti-Mek Gear, skill == 8 does not)', () => {
      const trained = computeInfantrySourceConstruction(
        parseBlk(`
<UnitType>
Infantry
</UnitType>
<Name>
Legacy AM
</Name>
<Model>
Trained
</Model>
<year>
3025
</year>
<type>
IS Level 1
</type>
<motion_type>
Leg
</motion_type>
<squad_size>
7
</squad_size>
<squadn>
4
</squadn>
<Primary>
InfantryAssaultRifle
</Primary>
<antimek>
5
</antimek>
`),
      );
      expect(trained.available).toBe(true);
      if (trained.available) {
        expect(trained.terms['trooper.antiMekGear']).toBeCloseTo(
          28 * 0.015,
          12,
        );
        expect(trained.weightExact).toBeCloseTo(28 * (0.085 + 0.015), 12);
      }

      const untrained = computeInfantrySourceConstruction(
        parseBlk(`
<UnitType>
Infantry
</UnitType>
<Name>
Legacy AM
</Name>
<Model>
Untrained
</Model>
<year>
3025
</year>
<type>
IS Level 1
</type>
<motion_type>
Leg
</motion_type>
<squad_size>
7
</squad_size>
<squadn>
4
</squadn>
<Primary>
InfantryAssaultRifle
</Primary>
<antimek>
8
</antimek>
`),
      );
      expect(untrained.available).toBe(true);
      if (untrained.available) {
        expect(untrained.terms['trooper.antiMekGear']).toBeUndefined();
        expect(untrained.weightExact).toBeCloseTo(28 * 0.085, 12);
      }
    });

    it('handles custom beast mount and Clan AP Gauss Rifle + :ShotsN# bin without misclassification', () => {
      const customBeast = computeInfantrySourceConstruction(
        parseBlk(`
<UnitType>
Infantry
</UnitType>
<Name>
Custom Riders
</Name>
<Model>
Gryphon
</Model>
<year>
3050
</year>
<type>
IS Level 4
</type>
<motion_type>
Beast:Custom:Gryphon,VERY_LARGE,5.5,4,VTOL,2,1,2.0,0,1,0
</motion_type>
<Field Guns Equipment>
Autocannon/10
</Field Guns Equipment>
<squad_size>
2
</squad_size>
<squadn>
3
</squadn>
<Primary>
InfantryAssaultRifle
</Primary>
`),
      );
      expect(customBeast.available).toBe(true);
      if (customBeast.available) {
        expect(customBeast.weightExact).toBeCloseTo((5.5 + 0.2 * 2) * 3, 12);
        expect(customBeast.weightRounded).toBe(18);
        expect(customBeast.weightDesign).toBe(18);
        expect(customBeast.terms).toEqual({
          'mount.weight': 5.5 * 3,
          'mount.trooperGear': 0.2 * 2 * 3,
        });
      }

      const apGauss = computeInfantrySourceConstruction(
        parseBlk(`
<UnitType>
Infantry
</UnitType>
<Name>
Clan Field Gun
</Name>
<Model>
AP Gauss
</Model>
<year>
3070
</year>
<type>
Clan Level 2
</type>
<motion_type>
Motorized
</motion_type>
<Field Guns Equipment>
CLAPGaussRifle
CLAPGaussRifle Ammo:Shots20#
</Field Guns Equipment>
<squad_size>
5
</squad_size>
<squadn>
2
</squadn>
<Primary>
InfantryAssaultRifle
</Primary>
`),
      );
      expect(apGauss.available).toBe(true);
      if (apGauss.available) {
        expect(apGauss.weightExact).toBeCloseTo(10 * 0.195 + 0.5 + 1, 12);
        expect(apGauss.weightRounded).toBe(3.5);
        expect(apGauss.terms).toEqual({
          'trooper.base': 10 * 0.195,
          'fieldWeapon.0': 0.5,
          'ammo.0': 1,
        });
      }
    });
  });

  describe('explicit unavailable cases (never substituting or zero-filling)', () => {
    it('reports unavailable for non-infantry BLK documents', () => {
      const tank = parseBlk(`
<UnitType>
Tank
</UnitType>
<Name>
Scorpion Light Tank
</Name>
<Model>
Standard
</Model>
<Tonnage>
25
</Tonnage>
<year>
2510
</year>
<type>
IS Level 1
</type>
<motion_type>
Tracked
</motion_type>
<cruiseMP>
4
</cruiseMP>
`);
      const result = computeInfantrySourceConstruction(tank);
      expect(result.available).toBe(false);
      if (!result.available) {
        expect(result.reason).toMatch(/Infantry/i);
      }
    });

    it('reports unavailable when squad_size, squadn, or motion_type is missing or invalid', () => {
      const missingMotion = parseBlk(`
<UnitType>
Infantry
</UnitType>
<Name>
Broken
</Name>
<Model>
NoMotion
</Model>
<year>
3025
</year>
<type>
IS Level 1
</type>
<squad_size>
7
</squad_size>
<squadn>
4
</squadn>
`);
      expect(computeInfantrySourceConstruction(missingMotion).available).toBe(
        false,
      );

      // "Foot" is NOT a valid MegaMek EntityMovementMode (BLKInfantryFile rejects NONE)
      const invalidMotion = parseBlk(`
<UnitType>
Infantry
</UnitType>
<Name>
Broken
</Name>
<Model>
FootMode
</Model>
<year>
3025
</year>
<type>
IS Level 1
</type>
<motion_type>
Foot
</motion_type>
<squad_size>
7
</squad_size>
<squadn>
4
</squadn>
`);
      expect(computeInfantrySourceConstruction(invalidMotion).available).toBe(
        false,
      );

      const unknownBeast = parseBlk(`
<UnitType>
Infantry
</UnitType>
<Name>
Broken
</Name>
<Model>
Dragon
</Model>
<year>
3025
</year>
<type>
IS Level 1
</type>
<motion_type>
Beast:Dragon
</motion_type>
<squad_size>
7
</squad_size>
<squadn>
4
</squadn>
`);
      expect(computeInfantrySourceConstruction(unknownBeast).available).toBe(
        false,
      );

      const badSquad = parseBlk(`
<UnitType>
Infantry
</UnitType>
<Name>
Broken
</Name>
<Model>
ZeroSquad
</Model>
<year>
3025
</year>
<type>
IS Level 1
</type>
<motion_type>
Leg
</motion_type>
<squad_size>
0
</squad_size>
<squadn>
4
</squadn>
`);
      expect(computeInfantrySourceConstruction(badSquad).available).toBe(false);
    });

    it('reports unavailable with unresolved list for unknown or variable-size field guns', () => {
      const unknownGun = parseBlk(`
<UnitType>
Infantry
</UnitType>
<Name>
Unknown Gun
</Name>
<Model>
Test
</Model>
<year>
3050
</year>
<type>
IS Level 2
</type>
<motion_type>
Motorized
</motion_type>
<Field Guns Equipment>
Autocannon/10
Unknown Plasma Cannon
</Field Guns Equipment>
<squad_size>
7
</squad_size>
<squadn>
4
</squadn>
<Primary>
InfantryAssaultRifle
</Primary>
`);
      const res1 = computeInfantrySourceConstruction(unknownGun);
      expect(res1.available).toBe(false);
      if (!res1.available) {
        expect(res1.unresolved).toEqual(['Unknown Plasma Cannon']);
      }

      const variableSize = parseBlk(`
<UnitType>
Infantry
</UnitType>
<Name>
Variable Size
</Name>
<Model>
Test
</Model>
<year>
3050
</year>
<type>
IS Level 2
</type>
<motion_type>
Motorized
</motion_type>
<Field Guns Equipment>
Autocannon/10:SIZE:2.5
</Field Guns Equipment>
<squad_size>
7
</squad_size>
<squadn>
4
</squadn>
<Primary>
InfantryAssaultRifle
</Primary>
`);
      const res2 = computeInfantrySourceConstruction(variableSize);
      expect(res2.available).toBe(false);
      if (!res2.available) {
        expect(res2.unresolved).toEqual(['Autocannon/10:SIZE:2.5']);
      }
    });

    it('reports unavailable for non-integer specialization or antimek tags', () => {
      const badSpec = parseBlk(`
<UnitType>
Infantry
</UnitType>
<Name>
Bad Spec
</Name>
<Model>
Test
</Model>
<year>
3050
</year>
<type>
IS Level 2
</type>
<motion_type>
Leg
</motion_type>
<squad_size>
7
</squad_size>
<squadn>
4
</squadn>
<specialization>
paratroops
</specialization>
`);
      expect(computeInfantrySourceConstruction(badSpec).available).toBe(false);

      const badAm = parseBlk(`
<UnitType>
Infantry
</UnitType>
<Name>
Bad AM
</Name>
<Model>
Test
</Model>
<year>
3050
</year>
<type>
IS Level 2
</type>
<motion_type>
Leg
</motion_type>
<squad_size>
7
</squad_size>
<squadn>
4
</squadn>
<antimek>
yes
</antimek>
`);
      expect(computeInfantrySourceConstruction(badAm).available).toBe(false);
    });
  });
});
