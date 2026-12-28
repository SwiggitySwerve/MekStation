import { BattleArmorUnitHandler } from '@/services/units/handlers/BattleArmorUnitHandler';

import {
  validateBattleArmorSourceCriticals,
  validateBattleArmorUnitCriticals,
} from '../sourceCritical';
import { getBattleArmorMountSlotCapacities } from '../sourceCriticalRules';
import { validateBattleArmorSource } from '../validation';
import { parseBattleArmorTags } from './blkFixtures.test-helpers';

// Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587 & mm-data 50f7efef0c9f775b0258f8283525ed4f906e1985.
const handler = new BattleArmorUnitHandler();

const parseBlk = (tags: Record<string, string>) =>
  parseBattleArmorTags('3075', tags);

const fenrirModularTurret = {
  type: 'IS Level 2',
  motion_type: 'Leg',
  cruiseMP: '4',
  armor: '5',
  'Trooper Count': '4',
  weightclass: '4',
  chassis: 'quad',
  Turret: 'Modular:3',
  'Squad Equipment': 'ISBAERMediumLaser:TU',
};

describe('Battle Armor source critical-slot and unallocated-equipment validation (MegaMek 48fcb2f64)', () => {
  const makeDoc = (equip: string[], extra: Record<string, string> = {}) =>
    parseBlk({
      type: 'IS Level 2',
      motion_type: 'Leg',
      cruiseMP: '1',
      armor: '6',
      'Trooper Count': '4',
      weightclass: '2',
      chassis: 'biped',
      'Squad Equipment': equip.join('\n'),
      ...extra,
    });

  describe('slot capacities (BattleArmor.java:1640-1709)', () => {
    it('matches pinned biped and quad slot tables including standard and modular turret body deductions', () => {
      for (const [weightClass, isQuad, BODY, LA, RA] of [
        [0, false, 2, 2, 2],
        [1, false, 4, 2, 2],
        [2, false, 4, 3, 3],
        [3, false, 6, 3, 3],
        [4, false, 6, 4, 4],
        [0, true, 0, 0, 0],
        [4, true, 11, 0, 0],
      ] as const) {
        expect(
          getBattleArmorMountSlotCapacities({ weightClass, isQuad }),
        ).toEqual({ BODY, LA, RA, TU: 0 });
      }

      for (const [modularTurret, BODY] of [
        [false, 10],
        [true, 9],
      ] as const) {
        expect(
          getBattleArmorMountSlotCapacities({
            weightClass: 4,
            isQuad: true,
            turretCapacity: 3,
            modularTurret,
          }),
        ).toEqual({ BODY, LA: 0, RA: 0, TU: 3 });
      }
    });
  });

  describe('canonical valid controls', () => {
    it('accepts Achileus [David] with spreadable Improved Stealth, APM rifle, manipulators, and slotless jump jets', () => {
      const doc = parseBlk({
        Name: 'Achileus Light Battle Armor',
        year: '3064',
        type: 'IS Level 2',
        motion_type: 'Jump',
        cruiseMP: '1',
        jumpingMP: '3',
        armor_type: '33',
        armor_tech: '3',
        armor: '6',
        'Trooper Count': '4',
        weightclass: '1',
        chassis: 'biped',
        'Squad Equipment': [
          'BADavidLightGaussRifle:RA',
          'BAAPMount:LA',
          'InfantryAssaultRifle:APM',
          'BABasicManipulator:LA',
          'BABasicManipulator:RA',
          'IS BA Stealth (Improved):Body',
          'IS BA Stealth (Improved):RA',
          'IS BA Stealth (Improved):Body',
          'IS BA Stealth (Improved):Body',
          'IS BA Stealth (Improved):Body',
          'SwarmMek',
          'SwarmWeaponMek',
          'StopSwarm',
          'LegAttack',
        ].join('\n'),
        slotless_equipment: 'BAJumpJet',
      });
      const result = validateBattleArmorSourceCriticals(doc);
      expect(result.errors).toEqual([]);
      expect(result.unresolved).toEqual([]);
      expect(result.isValid).toBe(true);
    });

    it('accepts Elemental [Laser] (Clan Point), Fenrir (Quad Modular:3 turret), Centaur (DWP + 2 ammo bins), and Buraq (spreadable Myomer Booster)', () => {
      const elemental = parseBlk({
        type: 'Clan Level 2',
        motion_type: 'Jump',
        cruiseMP: '1',
        jumpingMP: '3',
        armor: '10',
        'Trooper Count': '5',
        weightclass: '2',
        chassis: 'biped',
        'Point Equipment': [
          'CLBASmall Laser:RA',
          'CLBASRM2:Body',
          'BA-SRM2 Ammo:Body:Shots2#',
          'BAAPMount:LA',
          'InfantryAssaultRifle:APM:LA',
          'BABattleClaw:LA',
        ].join('\n'),
        slotless_equipment: 'BAJumpJet',
      });
      expect(validateBattleArmorSourceCriticals(elemental).isValid).toBe(true);

      const fenrir = parseBlk(fenrirModularTurret);
      const fenrirRes = validateBattleArmorSourceCriticals(fenrir);
      expect(fenrirRes.errors).toEqual([]);
      expect(fenrirRes.isValid).toBe(true);
      expect(fenrirRes.capacities).toEqual({ BODY: 9, LA: 0, RA: 0, TU: 3 });

      const centaur = parseBlk({
        type: 'IS Level 3',
        motion_type: 'Leg',
        cruiseMP: '2',
        armor_type: '38',
        armor_tech: '5',
        armor: '7',
        'Trooper Count': '4',
        weightclass: '3',
        chassis: 'biped',
        'Squad Equipment': [
          'BABasicManipulator:LA',
          'BABasicManipulator:RA',
          'ISBATubeArtillery:DWP',
          'ISDetachableWeaponPack:Body',
          'BA-Magnetic Clamp:Body',
          'ISBASmallLaser:LA',
          'ISBATubeArtilleryAmmo:DWP:Shots4#',
          'ISBATubeArtilleryAmmo:DWP:Shots4#',
          'IS BA Reactive (Blazer):Body',
        ].join('\n'),
      });
      const centaurRes = validateBattleArmorSourceCriticals(centaur);
      expect(centaurRes.errors).toEqual([]);
      expect(centaurRes.isValid).toBe(true);

      const buraq = parseBlk({
        type: 'Clan Level 3',
        motion_type: 'Leg',
        cruiseMP: '5',
        armor: '7',
        'Trooper Count': '4',
        weightclass: '2',
        chassis: 'quad',
        'Point Equipment': [
          'CLBAMyomerBooster:Body',
          'CLBAMyomerBooster:Body',
          'CLBAMyomerBooster:Body',
          'BASearchlight:Body',
          'CLImprovedSensors:Body',
          'Machine Gun (Bearhunter AC):Body',
        ].join('\n'),
      });
      const buraqRes = validateBattleArmorSourceCriticals(buraq);
      expect(buraqRes.errors).toEqual([]);
      expect(buraqRes.isValid).toBe(true);
    });

    it('accepts Nephilim (per-trooper DWP Taser + Mimetic), Kanazuchi (BAMEA + dual Body APM), and Nighthawk PA(L)', () => {
      const dwpTaser = 'ISDetachableWeaponPack:Body\nISBATaser:DWP';
      const nephilim = parseBlk({
        Name: 'Nephilim Assault Battle Armor',
        type: 'IS Level 3',
        motion_type: 'Leg',
        cruiseMP: '2',
        armor_type: '36',
        armor_tech: '5',
        armor: '18',
        'Trooper Count': '4',
        weightclass: '4',
        chassis: 'biped',
        'Squad Equipment': [
          'ISBAHeavyMachineGun:RA',
          'ISBALRM2OS:Body',
          'BAHeavyBattleClaw:LA',
          'IS BA Mimetic:Body',
          'IS BA Mimetic:LA',
          'IS BA Mimetic:LA',
          'IS BA Mimetic:RA',
          'IS BA Mimetic:RA',
          'IS BA Mimetic:RA',
          'IS BA Mimetic:LA',
        ].join('\n'),
        'Trooper 1 Equipment': dwpTaser,
        'Trooper 2 Equipment': dwpTaser,
        'Trooper 3 Equipment': dwpTaser,
        'Trooper 4 Equipment': dwpTaser,
      });
      const nephilimRes = validateBattleArmorSourceCriticals(nephilim);
      expect(nephilimRes.errors).toEqual([]);
      expect(nephilimRes.unresolved).toEqual([]);
      expect(nephilimRes.isValid).toBe(true);

      const kanazuchi = parseBlk({
        Name: 'Kanazuchi Assault Battle Armor',
        type: 'IS Level 2',
        motion_type: 'Leg',
        cruiseMP: '1',
        armor: '18',
        'Trooper Count': '4',
        weightclass: '4',
        chassis: 'biped',
        'Squad Equipment': [
          'ISBASupportPPC:RA',
          'ISBASupportPPC:LA',
          'ISBAMRM1:Body',
          'ISBAMRM1:Body',
          'IS MRM 1 Ammo:Body:Shots4#',
          'IS MRM 1 Ammo:Body:Shots4#',
          'BAMEA:LA',
          'BAHeavyBattleClaw:LA',
          'BAAPMount:Body',
          'InfantryAssaultRifle:APM',
          'BAAPMount:Body',
          'InfantryAssaultRifle:APM',
        ].join('\n'),
      });
      const kanazuchiRes = validateBattleArmorSourceCriticals(kanazuchi);
      expect(kanazuchiRes.errors).toEqual([]);
      expect(kanazuchiRes.unresolved).toEqual([]);
      expect(kanazuchiRes.isValid).toBe(true);

      const nighthawk = parseBlk({
        Name: 'Nighthawk PA(L)',
        type: 'IS Level 2',
        motion_type: 'Jump',
        cruiseMP: '2',
        jumpingMP: '3',
        armor_type: '32',
        armor_tech: '3',
        armor: '2',
        'Trooper Count': '4',
        weightclass: '0',
        chassis: 'biped',
        'Squad Equipment': [
          'IS BA ECM:Body',
          'BAArmoredGlove:LA',
          'BAArmoredGlove:RA',
          'Laser Rifle (Mauser 960):APM',
          'BAExtendedLifeSupport:Body',
          'IS BA Stealth (Standard):LA',
          'IS BA Stealth (Standard):RA',
          'IS BA Stealth (Standard):RA',
          'IS BA Stealth (Standard):LA',
        ].join('\n'),
        slotless_equipment: 'BAJumpJet',
      });
      const nighthawkRes = validateBattleArmorSourceCriticals(nighthawk);
      expect(nighthawkRes.errors).toEqual([]);
      expect(nighthawkRes.unresolved).toEqual([]);
      expect(nighthawkRes.isValid).toBe(true);
    });
  });

  describe('unallocated equipment & zero-slot controls (TestBattleArmor.java:931-966)', () => {
    it('rejects Clan Interface Armor unallocated BABattleMechNIU and passes when allocated to Body', () => {
      const base = {
        Name: 'Clan Interface Armor',
        year: '3083',
        type: 'Mixed (Clan Chassis) Experimental',
        motion_type: 'Leg',
        cruiseMP: '3',
        armor: '2',
        'Trooper Count': '1',
        weightclass: '0',
        chassis: 'biped',
      };
      const mounts = [
        'BAArmoredGlove:LA',
        'BAArmoredGlove:RA',
        'BAAPMount:RA',
        'BAAPMount:LA',
        'Mission Equipment Storage:LA:SIZE:30.0',
        'Mission Equipment Storage:RA:SIZE:30.0',
      ];
      const invalidDoc = parseBlk({
        ...base,
        'Point Equipment': [...mounts, 'BABattleMechNIU'].join('\n'),
      });
      const invalidRes = validateBattleArmorSourceCriticals(invalidDoc);
      expect(invalidRes.isValid).toBe(false);
      expect(invalidRes.issues.some((i) => i.code === 'unallocated')).toBe(
        true,
      );
      expect(invalidRes.errors.join('\n')).toMatch(/Unallocated Equipment/i);

      const fixedDoc = parseBlk({
        ...base,
        'Point Equipment': [...mounts, 'BABattleMechNIU:Body'].join('\n'),
      });
      const fixedRes = validateBattleArmorSourceCriticals(fixedDoc);
      expect(fixedRes.errors).toEqual([]);
      expect(fixedRes.isValid).toBe(true);
    });

    it('rejects general unallocated BA weapons, misc, ammo, slotless non-zero items, and non-APM infantry weapons', () => {
      for (const [label, doc] of [
        ['unallocated weapon', makeDoc(['ISBASmallLaser'])],
        ['unallocated misc', makeDoc(['BASearchlight'])],
        ['unallocated ammo', makeDoc(['BA-SRM2 Ammo:Shots2#'])],
        [
          'non-zero item in slotless_equipment',
          makeDoc([], { slotless_equipment: 'BASearchlight' }),
        ],
        [
          'zero-slot infantry weapon without :APM',
          makeDoc(['InfantryAssaultRifle']),
        ],
      ] as const) {
        const res = validateBattleArmorSourceCriticals(doc);
        expect({ label, isValid: res.isValid }).toEqual({
          label,
          isValid: false,
        });
        expect(res.issues.some((i) => i.code === 'unallocated')).toBe(true);
      }
    });

    it('accepts zero-slot non-manipulator items at MOUNT_LOC_NONE', () => {
      const doc = parseBlk({
        type: 'IS Level 3',
        motion_type: 'Jump',
        cruiseMP: '1',
        jumpingMP: '3',
        armor: '5',
        'Trooper Count': '4',
        weightclass: '1',
        chassis: 'biped',
        'Squad Equipment': [
          'HHSearchlight',
          'BAMechanicalJumpBooster',
          'LegAttack',
          'SwarmMek',
          'SwarmWeaponMek',
          'StopSwarm',
        ].join('\n'),
        slotless_equipment: 'BAJumpJet',
      });
      const res = validateBattleArmorSourceCriticals(doc);
      expect(res.errors).toEqual([]);
      expect(res.isValid).toBe(true);
    });
  });

  describe('trooper/point isolation, squad Taser/NARC bans, and slot/weapon limits', () => {
    it('isolates per-trooper slot usage and applies Squad/Point mounts to all troopers', () => {
      // PA(L) biped has 2 Body slots. Trooper 1 & 2 each mount a 2-slot item -> valid.
      const separateTroopers = parseBlk({
        type: 'IS Level 2',
        motion_type: 'Leg',
        cruiseMP: '1',
        armor: '2',
        'Trooper Count': '2',
        weightclass: '0',
        chassis: 'biped',
        'Trooper 1 Equipment': 'ISBAMineDispenser:Body',
        'Trooper 2 Equipment': 'ISBAMineDispenser:Body',
      });
      expect(validateBattleArmorSourceCriticals(separateTroopers).isValid).toBe(
        true,
      );

      // Adding a 1-slot Squad Body mount overflows Trooper 1 (2 + 1 > 2).
      const overflowTrooper1 = parseBlk({
        type: 'IS Level 2',
        motion_type: 'Leg',
        cruiseMP: '1',
        armor: '2',
        'Trooper Count': '2',
        weightclass: '0',
        chassis: 'biped',
        'Squad Equipment': 'BASearchlight:Body',
        'Trooper 1 Equipment': 'ISBAMineDispenser:Body',
      });
      const res = validateBattleArmorSourceCriticals(overflowTrooper1);
      expect(res.isValid).toBe(false);
      expect(
        res.issues.some(
          (i) =>
            i.code === 'slot-overflow' &&
            i.entityLocation === 1 &&
            i.mountLoc === 'BODY',
        ),
      ).toBe(true);

      // Clan Point block is read (not Squad block) per BLKBattleArmorFile.java:159-162.
      const clanPointOverflow = parseBlk({
        type: 'Clan Level 2',
        motion_type: 'Leg',
        cruiseMP: '1',
        armor: '2',
        'Trooper Count': '5',
        weightclass: '0',
        chassis: 'biped',
        'Point Equipment': [
          'BASearchlight:Body',
          'ISBAMineDispenser:Body',
        ].join('\n'),
      });
      expect(
        validateBattleArmorSourceCriticals(clanPointOverflow).isValid,
      ).toBe(false);
    });

    it('bans BA Taser and BA NARC as squad/point weapons but allows individual trooper mounts (TestBattleArmor.java:684-696)', () => {
      for (const [weapon, block, code, header] of [
        [
          'ISBATaser:Body',
          'Squad Equipment',
          'taser-squad',
          {
            type: 'IS Level 3',
            motion_type: 'Leg',
            cruiseMP: '2',
            armor: '10',
            'Trooper Count': '4',
            weightclass: '3',
            chassis: 'biped',
          },
        ],
        [
          'CLBACompactNarc:Body',
          'Point Equipment',
          'narc-squad',
          {
            type: 'Clan Level 2',
            motion_type: 'Leg',
            cruiseMP: '1',
            armor: '10',
            'Trooper Count': '5',
            weightclass: '2',
            chassis: 'biped',
          },
        ],
      ] as const) {
        const shared = parseBlk({ ...header, [block]: weapon });
        expect(
          validateBattleArmorSourceCriticals(shared).issues.some(
            (i) => i.code === code,
          ),
        ).toBe(true);

        const single = parseBlk({ ...header, 'Trooper 1 Equipment': weapon });
        expect(validateBattleArmorSourceCriticals(single).isValid).toBe(true);
      }
    });

    it('enforces turret slot capacity, quad turret body slot deduction, and turret-to-body weapon rollover', () => {
      // Mounting :TU with no <Turret> tag fails slot overflow (0 turret slots).
      const noTurret = parseBlk({
        type: 'IS Level 2',
        motion_type: 'Leg',
        cruiseMP: '3',
        armor: '5',
        'Trooper Count': '4',
        weightclass: '4',
        chassis: 'quad',
        'Squad Equipment': 'ISBASmallLaser:TU',
      });
      expect(
        validateBattleArmorSourceCriticals(noTurret).issues.some(
          (i) => i.code === 'slot-overflow' && i.mountLoc === 'TU',
        ),
      ).toBe(true);

      // 4-slot weapon in 3-slot turret fails.
      const turretOverflow = parseBlk({
        type: 'IS Level 2',
        motion_type: 'Leg',
        cruiseMP: '3',
        armor: '5',
        'Trooper Count': '4',
        weightclass: '4',
        chassis: 'quad',
        Turret: 'Modular:3',
        'Squad Equipment': 'ISBALRM5:TU',
      });
      expect(
        validateBattleArmorSourceCriticals(turretOverflow).issues.some(
          (i) => i.code === 'slot-overflow' && i.mountLoc === 'TU',
        ),
      ).toBe(true);

      // Light Quad base Body = 5. Standard turret -> 4 Body crits; Modular turret -> 3 Body crits.
      const fourBodyCrits = [
        'BASearchlight:Body',
        'BASearchlight:Body',
        'BASearchlight:Body',
        'BASearchlight:Body',
      ].join('\n');
      const lightQuad = {
        type: 'IS Level 2',
        motion_type: 'Leg',
        cruiseMP: '3',
        armor: '4',
        'Trooper Count': '4',
        weightclass: '1',
        chassis: 'quad',
        Turret: 'Standard:2',
        'Squad Equipment': fourBodyCrits,
      };
      const standardTurretQuad = parseBlk(lightQuad);
      expect(
        validateBattleArmorSourceCriticals(standardTurretQuad).isValid,
      ).toBe(true);

      const modularTurretQuad = parseBlk({ ...lightQuad, Turret: 'Modular:2' });
      expect(
        validateBattleArmorSourceCriticals(modularTurretQuad).issues.some(
          (i) => i.code === 'slot-overflow' && i.mountLoc === 'BODY',
        ),
      ).toBe(true);

      // Quad allows 4 AM weapons across Body + Turret; a 5th trips am-weapon-limit.
      const fiveAmWeapons = parseBlk({
        type: 'IS Level 2',
        motion_type: 'Leg',
        cruiseMP: '3',
        armor: '5',
        'Trooper Count': '4',
        weightclass: '4',
        chassis: 'quad',
        Turret: 'Standard:4',
        'Squad Equipment': [
          'ISBASmallLaser:Body',
          'ISBASmallLaser:Body',
          'ISBASmallLaser:Body',
          'ISBASmallLaser:TU',
          'ISBASmallLaser:TU',
        ].join('\n'),
      });
      expect(
        validateBattleArmorSourceCriticals(fiveAmWeapons).issues.some(
          (i) => i.code === 'am-weapon-limit' && i.mountLoc === 'BODY',
        ),
      ).toBe(true);
    });
  });

  describe('dedicated carriers (DWP, APM, Armored Glove, SSWM), ammo shots, and non-BA weapons', () => {
    it('validates DWP carrier links, empty carriers, light-BA restriction, and DWP ammo links', () => {
      const heavyBiped = (...equipment: string[]) =>
        parseBlk({
          type: 'IS Level 3',
          motion_type: 'Leg',
          cruiseMP: '2',
          armor: '8',
          'Trooper Count': '4',
          weightclass: '3',
          chassis: 'biped',
          'Squad Equipment': equipment.join('\n'),
        });

      // Unlinked :DWP weapon at NONE fails as unallocated.
      const dwpWeaponNoCarrier = heavyBiped('ISBAMediumLaser:DWP');
      expect(
        validateBattleArmorSourceCriticals(dwpWeaponNoCarrier).issues.some(
          (i) => i.code === 'unallocated',
        ),
      ).toBe(true);

      // :DWP weapon with explicit mount location but no DWP carrier fails dwp-link.
      const dwpLocatedNoCarrier = heavyBiped('ISBAMediumLaser:RA:DWP');
      expect(
        validateBattleArmorSourceCriticals(dwpLocatedNoCarrier).issues.some(
          (i) => i.code === 'dwp-link',
        ),
      ).toBe(true);

      // Two :DWP weapons with only one DWP carrier leaves the second unallocated.
      const twoDwpOneCarrier = heavyBiped(
        'ISDetachableWeaponPack:Body',
        'ISBAMediumLaser:DWP',
        'ISBASmallLaser:DWP',
      );
      expect(
        validateBattleArmorSourceCriticals(twoDwpOneCarrier).issues.some(
          (i) => i.code === 'unallocated',
        ),
      ).toBe(true);

      // Unlinked :DWP ammo (no matching :DWP weapon) fails as unallocated.
      const orphanDwpAmmo = heavyBiped(
        'ISDetachableWeaponPack:Body',
        'ISBAMediumLaser:DWP',
        'ISBATubeArtilleryAmmo:DWP:Shots4#',
      );
      expect(
        validateBattleArmorSourceCriticals(orphanDwpAmmo).issues.some(
          (i) => i.code === 'unallocated',
        ),
      ).toBe(true);

      // Empty DWP carrier fails dwp-carrier (TestBattleArmor.java:1412-1414).
      const emptyDwp = heavyBiped('ISDetachableWeaponPack:Body');
      expect(
        validateBattleArmorSourceCriticals(emptyDwp).issues.some(
          (i) => i.code === 'dwp-carrier',
        ),
      ).toBe(true);

      // DWP on Light BA fails dwp-carrier (TestBattleArmor.java:1436-1441).
      const lightDwp = parseBlk({
        type: 'IS Level 3',
        motion_type: 'Leg',
        cruiseMP: '2',
        armor: '5',
        'Trooper Count': '4',
        weightclass: '1',
        chassis: 'biped',
        'Squad Equipment': [
          'ISDetachableWeaponPack:Body',
          'ISBASmallLaser:DWP',
        ].join('\n'),
      });
      expect(
        validateBattleArmorSourceCriticals(lightDwp).issues.some(
          (i) => i.code === 'dwp-carrier',
        ),
      ).toBe(true);
    });

    it('validates APM carrier links, armored-glove AP cap, and arm AM+AP interaction', () => {
      // Infantry weapon mounted at :LA without BAAPMount/BAArmoredGlove fails apm-link.
      const apmNoCarrier = parseBlk({
        type: 'IS Level 2',
        motion_type: 'Leg',
        cruiseMP: '1',
        armor: '6',
        'Trooper Count': '4',
        weightclass: '2',
        chassis: 'biped',
        'Squad Equipment': 'InfantryAssaultRifle:APM:LA',
      });
      expect(
        validateBattleArmorSourceCriticals(apmNoCarrier).issues.some(
          (i) => i.code === 'apm-link',
        ),
      ).toBe(true);

      // Two armored gloves both mounting an AP weapon fails glove-ap-limit (TestBattleArmor.java:859-864).
      const twoGloveAp = parseBlk({
        type: 'IS Level 2',
        motion_type: 'Leg',
        cruiseMP: '1',
        armor: '6',
        'Trooper Count': '4',
        weightclass: '2',
        chassis: 'biped',
        'Squad Equipment': [
          'BAArmoredGlove:LA',
          'InfantryAssaultRifle:APM:LA',
          'BAArmoredGlove:RA',
          'InfantryAssaultRifle:APM:RA',
        ].join('\n'),
      });
      expect(
        validateBattleArmorSourceCriticals(twoGloveAp).issues.some(
          (i) => i.code === 'glove-ap-limit',
        ),
      ).toBe(true);

      // Arm with Armored Glove + BAAPMount (2 F_AP_MOUNTs) is legal without AM weapon,
      // but fails ap-weapon-limit when an AM weapon is also mounted in that arm (BattleArmor.java:1735-1750).
      const armAmAndTwoAp = parseBlk({
        type: 'IS Level 2',
        motion_type: 'Leg',
        cruiseMP: '1',
        armor: '6',
        'Trooper Count': '4',
        weightclass: '2',
        chassis: 'biped',
        'Squad Equipment': [
          'BAArmoredGlove:LA',
          'BAAPMount:LA',
          'ISBASmallLaser:LA',
        ].join('\n'),
      });
      expect(
        validateBattleArmorSourceCriticals(armAmAndTwoAp).issues.some(
          (i) => i.code === 'ap-weapon-limit' && i.mountLoc === 'LA',
        ),
      ).toBe(true);
    });

    it('validates SSWM count, quad SSWM ban, SSWM ammo match, ammo shots per crit, and non-BA weapons', () => {
      // Two SSWM weapons fail.
      const twoSswm = parseBlk({
        type: 'IS Level 2',
        motion_type: 'Leg',
        cruiseMP: '1',
        armor: '6',
        'Trooper Count': '4',
        weightclass: '2',
        chassis: 'biped',
        'Squad Equipment': [
          'ISBASmallLaser:SSWM:LA',
          'ISBASmallLaser:SSWM:RA',
        ].join('\n'),
      });
      expect(
        validateBattleArmorSourceCriticals(twoSswm).issues.some(
          (i) => i.code === 'sswm-limit',
        ),
      ).toBe(true);

      // SSWM on Quad fails.
      const quadSswm = parseBlk({
        type: 'IS Level 2',
        motion_type: 'Leg',
        cruiseMP: '3',
        armor: '6',
        'Trooper Count': '4',
        weightclass: '2',
        chassis: 'quad',
        'Squad Equipment': 'ISBASmallLaser:SSWM:Body',
      });
      expect(
        validateBattleArmorSourceCriticals(quadSswm).issues.some(
          (i) => i.code === 'sswm-quad',
        ),
      ).toBe(true);

      // Mismatched SSWM ammo fails; matched SSWM ammo passes.
      const badSswmAmmo = parseBlk({
        type: 'Clan Level 2',
        motion_type: 'Leg',
        cruiseMP: '2',
        armor: '7',
        'Trooper Count': '4',
        weightclass: '2',
        chassis: 'biped',
        'Point Equipment': [
          'CLBASRM4:SSWM:Body',
          'BA-SRM2 Ammo:SSWM:Body:Shots4#',
        ].join('\n'),
      });
      expect(
        validateBattleArmorSourceCriticals(badSswmAmmo).issues.some(
          (i) => i.code === 'sswm-ammo',
        ),
      ).toBe(true);

      // Ammo shots per crit: SRM max 4, BA Tube Artillery max 8.
      const tooManySrmShots = parseBlk({
        type: 'Clan Level 2',
        motion_type: 'Leg',
        cruiseMP: '1',
        armor: '8',
        'Trooper Count': '5',
        weightclass: '2',
        chassis: 'biped',
        'Point Equipment': ['CLBASRM2:Body', 'BA-SRM2 Ammo:Body:Shots5#'].join(
          '\n',
        ),
      });
      expect(
        validateBattleArmorSourceCriticals(tooManySrmShots).issues.some(
          (i) => i.code === 'ammo-shots',
        ),
      ).toBe(true);

      const tubeArtillery = (shots: number) =>
        parseBlk({
          type: 'IS Level 3',
          motion_type: 'Leg',
          cruiseMP: '1',
          armor: '8',
          'Trooper Count': '4',
          weightclass: '3',
          chassis: 'biped',
          'Squad Equipment': `ISBATubeArtillery:Body\nISBATubeArtilleryAmmo:Body:Shots${shots}#`,
        });
      const tubeArtillery8 = tubeArtillery(8);
      expect(validateBattleArmorSourceCriticals(tubeArtillery8).isValid).toBe(
        true,
      );

      const tubeArtillery9 = tubeArtillery(9);
      expect(
        validateBattleArmorSourceCriticals(tubeArtillery9).issues.some(
          (i) => i.code === 'ammo-shots',
        ),
      ).toBe(true);

      // Non-BA weapon mounted on BA fails non-ba-weapon (TestBattleArmor.java:728-733).
      const mekWeapon = parseBlk({
        type: 'IS Level 2',
        motion_type: 'Leg',
        cruiseMP: '1',
        armor: '8',
        'Trooper Count': '4',
        weightclass: '3',
        chassis: 'biped',
        'Squad Equipment': 'ISMediumLaser:Body',
      });
      expect(
        validateBattleArmorSourceCriticals(mekWeapon).issues.some(
          (i) => i.code === 'non-ba-weapon',
        ),
      ).toBe(true);
    });
  });

  describe('manipulator rules (TestBattleArmor.java:968-1030)', () => {
    it('validates unallocated, non-arm, quad, duplicate, pair-mounted, and BAMEA-XOR manipulators', () => {
      expect(
        validateBattleArmorSourceCriticals(
          makeDoc(['BABattleClaw']),
        ).issues.some((i) => i.code === 'manipulator-unallocated'),
      ).toBe(true);

      expect(
        validateBattleArmorSourceCriticals(
          makeDoc(['BABattleClaw:Body']),
        ).issues.some((i) => i.code === 'manipulator-location'),
      ).toBe(true);

      expect(
        validateBattleArmorSourceCriticals(
          makeDoc(['BABattleClaw:LA'], { chassis: 'quad' }),
        ).issues.some((i) => i.code === 'manipulator-quad'),
      ).toBe(true);

      expect(
        validateBattleArmorSourceCriticals(
          makeDoc(['BABattleClaw:LA', 'BABasicManipulator:LA']),
        ).issues.some((i) => i.code === 'manipulator-duplicate'),
      ).toBe(true);

      expect(
        validateBattleArmorSourceCriticals(
          makeDoc([
            'BABasicManipulatorMineClearance:LA',
            'BABasicManipulator:RA',
          ]),
        ).issues.some((i) => i.code === 'manipulator-pair'),
      ).toBe(true);

      // Single BAMEA + pair-mounted manipulator fails; dual BAMEA passes.
      const singleBamea = makeDoc(
        ['BABattleClawMagnets:LA', 'BABattleClawMagnets:RA', 'BAMEA:LA'],
        { weightclass: '4' },
      );
      expect(
        validateBattleArmorSourceCriticals(singleBamea).issues.some(
          (i) => i.code === 'manipulator-bamea',
        ),
      ).toBe(true);

      const dualBamea = makeDoc(
        [
          'BABattleClawMagnets:LA',
          'BABattleClawMagnets:RA',
          'BAMEA:LA',
          'BAMEA:RA',
        ],
        { weightclass: '4' },
      );
      expect(validateBattleArmorSourceCriticals(dualBamea).isValid).toBe(true);
    });
  });

  describe('validateBattleArmorSource IBattleArmor wiring & explicit gaps', () => {
    it('rejects an unallocated weapon on IBattleArmor and accepts turret Quads', () => {
      // A weapon that is not an NIU and has no location is rejected.
      const badElemDoc = parseBlk({
        type: 'Clan Level 2',
        motion_type: 'Jump',
        cruiseMP: '1',
        jumpingMP: '3',
        armor: '10',
        'Trooper Count': '5',
        weightclass: '2',
        chassis: 'biped',
        'Point Equipment': 'CLBASmall Laser',
      });
      const badParsed = handler.parse(badElemDoc);
      expect(badParsed.success).toBe(true);
      expect(
        validateBattleArmorSource(badParsed.data!.unit).some((e) =>
          /Unallocated Equipment/i.test(e),
        ),
      ).toBe(true);

      // Canonical Quad with Modular:3 turret still passes IBattleArmor-only validation
      // and records an explicit turret-capacity gap instead of assuming 0 turret slots.
      const fenrirDoc = parseBlk(fenrirModularTurret);
      const fenrirParsed = handler.parse(fenrirDoc);
      expect(fenrirParsed.success).toBe(true);
      expect(validateBattleArmorSource(fenrirParsed.data!.unit)).toEqual([]);
      const unitCrit = validateBattleArmorUnitCriticals(
        fenrirParsed.data!.unit,
      );
      expect(unitCrit.isValid).toBe(true);
      expect(unitCrit.gaps.some((g) => /turret/i.test(g))).toBe(true);
    });

    it('records explicit gaps for unrecognized equipment or invalid turret size instead of inventing constants', () => {
      const unknownDoc = parseBlk({
        type: 'IS Level 2',
        motion_type: 'Leg',
        cruiseMP: '1',
        armor: '6',
        'Trooper Count': '4',
        weightclass: '2',
        chassis: 'biped',
        Turret: 'Modular:abc',
        'Squad Equipment': 'ISMadeUpMysteryItem:Body',
      });
      const res = validateBattleArmorSourceCriticals(unknownDoc);
      expect(res.unresolved.some((u) => /ISMadeUpMysteryItem/.test(u))).toBe(
        true,
      );
      expect(res.gaps.some((g) => /Turret/i.test(g))).toBe(true);
    });
  });
});
