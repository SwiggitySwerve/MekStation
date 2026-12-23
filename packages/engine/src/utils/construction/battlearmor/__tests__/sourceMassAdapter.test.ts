import { BlkParserService } from '@/services/conversion/BlkParserService';
import {
  roundWeightToNearestKg,
  ceilComponentTons,
} from '@/utils/physical/weightUtils';

import { deriveBattleArmorSourceMass as deriveFromBarrel } from '../sourceMassAdapter';
import {
  computeBattleArmorStructureWeightTons,
  computeBattleArmorTurretWeightTons,
  deriveBattleArmorSourceMass,
} from '../sourceMassAdapter';

// Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587 & mm-data 50f7efef0c9f775b0258f8283525ed4f906e1985.
const parser = new BlkParserService();

function parseBlk(tags: Record<string, string>) {
  const text = Object.entries({
    UnitType: 'BattleArmor',
    Name: 'Fixture BA',
    year: '3064',
    ...tags,
  })
    .map(([tag, value]) => `<${tag}>\n${value}\n</${tag}>`)
    .join('\n');
  const parsed = parser.parse(text);
  if (!parsed.success) throw new Error(parsed.error.errors.join('; '));
  return parsed.data.document;
}

describe('deriveBattleArmorSourceMass (pinned MegaMek 48fcb2f64)', () => {
  // MiscType.java:4982-4989,5008-5017 at the pin. These identifiers
  // currently share one local catalog entry despite distinct native types.
  it.each([
    ['BABattleMechNIU:Body', 0.1],
    ['BABattleMechNIU', 0.1],
    ['BattleMech Neural Interface Unit:Body', 0.1],
    ['Direct Neural Interface Cockpit Modification', 0],
  ] as const)('distinguishes BA interface mass for %s', (name, mass) => {
    const facts = deriveBattleArmorSourceMass(
      parseBlk({
        type: 'IS Level 4',
        motion_type: 'Leg',
        cruiseMP: '3',
        armor: '2',
        'Trooper Count': '1',
        weightclass: '0',
        chassis: 'biped',
        'Squad Equipment': name,
      }),
    );
    expect(facts.unresolved).toEqual([]);
    expect(facts.terms['trooper.0.getWeightMiscEquip']).toBe(mass);
    expect(facts.weightTotal).toBeCloseTo(0.23 + mass, 10);
  });

  it('rejects an unknown motion mode and does not guess structure mass from it', () => {
    const doc = parseBlk({
      type: 'IS Level 2',
      motion_type: 'unrecognized',
      cruiseMP: '1',
      armor: '3',
      'Trooper Count': '4',
      weightclass: '1',
      chassis: 'biped',
    });
    const result = deriveBattleArmorSourceMass(doc);
    expect(result.quantities).toEqual({ weightDesign: 3, armorPoints: 12 });
    expect(result.quantityGaps.weightExact).toContain('motion_type');
  });

  it('derives IS biped jump suit with Improved Stealth and APM weapon (Achileus [David] Sqd4)', () => {
    // mm-data 50f7efef: data/mekfiles/battlearmor/3058Uu/Achileus BA (Sqd 4) [David].blk
    const doc = parseBlk({
      Name: 'Achileus Light Battle Armor',
      Model: '[David](Sqd4)',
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
      ].join('\n'),
      slotless_equipment: 'BAJumpJet',
    });

    const facts = deriveBattleArmorSourceMass(doc);
    expect(facts.unavailable).toBeUndefined();
    expect(facts.unresolved).toEqual([]);
    expect(facts.quantityGaps).toEqual({});
    expect(facts.termGaps).toEqual({});
    expect(facts.quantities).toEqual({
      weightDesign: 3,
      armorPoints: 24,
      weightExact: 2.56,
      weightRounded: 2.56,
    });
    // Slot capacity is measured separately from installed mass.
    expect('criticalSlots' in facts.quantities).toBe(false);
    expect(facts.weightTotal).toBeCloseTo(2.56, 12);
    expect(facts.roundedTotal).toBe(2.56);
    expect(facts.troopers).toHaveLength(4);
    for (const i of [0, 1, 2, 3]) {
      expect(facts.terms[`trooper.${i}.getWeightStructure`]).toBeCloseTo(
        0.175,
        12,
      );
      expect(facts.terms[`trooper.${i}.getWeightArmor`]).toBeCloseTo(0.36, 12);
      expect(facts.terms[`trooper.${i}.getWeightMisc`]).toBe(0);
      expect(facts.terms[`trooper.${i}.getWeightMiscEquip`]).toBeCloseTo(
        0.005,
        12,
      );
      expect(facts.terms[`trooper.${i}.getWeightWeapon`]).toBeCloseTo(0.1, 12);
      expect(facts.terms[`trooper.${i}.getWeightAmmo`]).toBe(0);
      expect(facts.terms[`trooper.${i}.rounding`]).toBeCloseTo(0, 12);
    }
  });

  it('derives Clan Point with Clan Standard armor, Battle Claw, and SRM ammo (Elemental [Laser] Sqd5)', () => {
    // mm-data 50f7efef: data/mekfiles/battlearmor/3058Uu/Elemental BA [Laser] (Sqd5).blk
    const doc = parseBlk({
      Name: 'Elemental Battle Armor',
      Model: '[Laser](Sqd5)',
      year: '2868',
      type: 'Clan Level 2',
      motion_type: 'Jump',
      cruiseMP: '1',
      jumpingMP: '3',
      armor_type: '28',
      armor_tech: '2',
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

    const facts = deriveBattleArmorSourceMass(doc);
    expect(facts.unresolved).toEqual([]);
    expect(facts.quantities).toEqual({
      weightDesign: 5,
      armorPoints: 50,
      weightExact: 4.9,
      weightRounded: 4.9,
    });
    expect(facts.terms['trooper.0.getWeightStructure']).toBeCloseTo(0.4, 12);
    expect(facts.terms['trooper.0.getWeightArmor']).toBeCloseTo(0.25, 12);
    expect(facts.terms['trooper.0.getWeightMiscEquip']).toBeCloseTo(0.02, 12);
    expect(facts.terms['trooper.0.getWeightWeapon']).toBeCloseTo(0.27, 12);
    expect(facts.terms['trooper.0.getWeightAmmo']).toBeCloseTo(0.04, 12);
    expect(facts.troopers).toHaveLength(5);
  });

  it('derives Quad with 2 free ground MP and modular turret weight (Fenrir [ERML] Sqd4)', () => {
    // mm-data 50f7efef: data/mekfiles/battlearmor/3058Uu/Fenrir BA [ERML] (Sqd4).blk
    // TestBattleArmor.java:77 (QUAD_FREE_MP=2), :435-453 (getWeightTurret -> getWeightMisc).
    const doc = parseBlk({
      Name: 'Fenrir Battle Armor',
      Model: '[ERML](Sqd4)',
      year: '3064',
      type: 'IS Level 2',
      motion_type: 'Leg',
      cruiseMP: '4',
      jumpingMP: '0',
      armor_type: '28',
      armor_tech: '3',
      armor: '5',
      'Trooper Count': '4',
      weightclass: '4',
      chassis: 'quad',
      turret: 'Modular:3',
      'Squad Equipment': 'ISBAERMediumLaser:TU',
    });

    const facts = deriveBattleArmorSourceMass(doc);
    expect(facts.unresolved).toEqual([]);
    expect(facts.quantities).toEqual({
      weightDesign: 8,
      armorPoints: 20,
      weightExact: 8,
      weightRounded: 8,
    });
    expect(facts.terms['trooper.0.getWeightStructure']).toBeCloseTo(0.87, 12);
    expect(facts.terms['trooper.0.getWeightMisc']).toBeCloseTo(0.08, 12);
    expect(facts.terms['trooper.0.getWeightArmor']).toBeCloseTo(0.25, 12);
    expect(facts.terms['trooper.0.getWeightWeapon']).toBeCloseTo(0.8, 12);
    // Non-modular turret omits the +0.02 modular penalty.
    expect(computeBattleArmorTurretWeightTons(3, false)).toBeCloseTo(0.06, 12);
    expect(computeBattleArmorTurretWeightTons(0, true)).toBe(0);
  });

  it('applies RoundWeight.NEXT_KG on :DWP weapons and Clan Fire Resistant armor (Golem Rock Golem Sqd4)', () => {
    // mm-data 50f7efef: data/mekfiles/battlearmor/3075/Golem AA (Rock Golem) (Sqd4).blk
    // Mounted.java:739-741 + RoundWeight.java:58,62-68: 0.325 * 0.75 = 0.24375 -> NEXT_KG 0.244.
    const doc = parseBlk({
      Name: 'Golem Assault Armor',
      Model: '(Rock Golem)(Sqd4)',
      year: '3072',
      type: 'Clan Level 3',
      motion_type: 'Leg',
      cruiseMP: '2',
      jumpingMP: '0',
      armor_type: '35',
      armor_tech: '12',
      armor: '18',
      'Trooper Count': '4',
      weightclass: '4',
      chassis: 'biped',
      'Point Equipment': [
        'ISDetachableWeaponPack:RA',
        'CLBAHeavy Recoilless Rifle:DWP',
        'ISDetachableWeaponPack:LA',
        'CLBAHeavy Recoilless Rifle:DWP',
        'CLBASRM5OS:Body',
        'BABasicManipulator:LA',
        'BABasicManipulator:RA',
        'Clan BA Fire Resistant:Body',
        'Clan BA Fire Resistant:RA',
        'Clan BA Fire Resistant:LA',
        'Clan BA Fire Resistant:Body',
        'Clan BA Fire Resistant:Body',
      ].join('\n'),
    });

    const facts = deriveBattleArmorSourceMass(doc);
    expect(facts.unresolved).toEqual([]);
    expect(facts.quantities).toEqual({
      weightDesign: 8,
      armorPoints: 72,
      weightExact: 7.952,
      weightRounded: 7.952,
    });
    expect(facts.terms['trooper.0.getWeightStructure']).toBeCloseTo(0.86, 12);
    expect(facts.terms['trooper.0.getWeightArmor']).toBeCloseTo(0.54, 12);
    expect(facts.terms['trooper.0.getWeightMiscEquip']).toBe(0);
    // 0.244 + 0.244 + 0.100 = 0.588 (not 0.24375*2+0.1=0.5875 or 0.243*2+0.1=0.586).
    expect(facts.terms['trooper.0.getWeightWeapon']).toBeCloseTo(0.588, 12);
  });

  it('applies IS vs Clan :SSWM multipliers on weapons and ammo (Kage IS 0.5x & Callisto Clan 0.4x)', () => {
    // mm-data 50f7efef: data/mekfiles/battlearmor/3058Uu/Kage Light BA [Flamer] (Sqd4).blk
    const kage = parseBlk({
      Name: 'Kage Light Battle Armor',
      year: '3056',
      type: 'IS Level 2',
      motion_type: 'Jump',
      cruiseMP: '1',
      jumpingMP: '3',
      armor_type: '31',
      armor_tech: '3',
      armor: '5',
      'Trooper Count': '4',
      weightclass: '1',
      chassis: 'biped',
      'Squad Equipment': [
        'BAArmoredGlove:LA',
        'BAArmoredGlove:RA',
        'InfantryAssaultRifle:APM:RA',
        'BAPartialWing:Body',
        'CLBAFlamer:SSWM:RA',
        'IS BA Stealth (Basic):Body',
        'IS BA Stealth (Basic):Body',
        'IS BA Stealth (Basic):Body',
      ].join('\n'),
      slotless_equipment: 'BAJumpJet',
    });
    const kageFacts = deriveBattleArmorSourceMass(kage);
    expect(kageFacts.unresolved).toEqual([]);
    expect(kageFacts.quantities.weightExact).toBeCloseTo(2.9, 12);
    expect(kageFacts.terms['trooper.0.getWeightArmor']).toBeCloseTo(0.275, 12);
    expect(kageFacts.terms['trooper.0.getWeightMiscEquip']).toBeCloseTo(
      0.2,
      12,
    );
    expect(kageFacts.terms['trooper.0.getWeightWeapon']).toBeCloseTo(0.075, 12);

    // mm-data 50f7efef: data/mekfiles/battlearmor/Rec Guides ilClan/Vol 31/Callisto B BA [SRM](Sqd4).blk
    const callisto = parseBlk({
      Name: 'Callisto Battle Armor',
      year: '3147',
      type: 'Clan Level 2',
      motion_type: 'Leg',
      cruiseMP: '3',
      jumpingMP: '0',
      armor_type: '28',
      armor_tech: '2',
      armor: '7',
      'Trooper Count': '4',
      weightclass: '2',
      chassis: 'biped',
      'Point Equipment': [
        'CLBAERSmallLaser:RA',
        'CLBASRM4:SSWM:Body',
        'BA-SRM4 Ammo:SSWM:Body:Shots4#',
        'BABattleClaw:LA',
      ].join('\n'),
    });
    const callistoFacts = deriveBattleArmorSourceMass(callisto);
    expect(callistoFacts.unresolved).toEqual([]);
    expect(callistoFacts.quantities.weightExact).toBeCloseTo(3.96, 12);
    expect(callistoFacts.terms['trooper.0.getWeightWeapon']).toBeCloseTo(
      0.406,
      12,
    );
    expect(callistoFacts.terms['trooper.0.getWeightAmmo']).toBeCloseTo(
      0.064,
      12,
    );
  });

  it('links multiple :DWP ammo bins to a single :DWP weapon (Centaur BA Sqd4)', () => {
    // mm-data 50f7efef: data/mekfiles/battlearmor/3145/Republic/Centaur BA (Sqd4).blk
    // MekFileParser.java:670-694 + Mounted.java:1323-1333: both bins stay linkedBy the DWP weapon.
    const doc = parseBlk({
      Name: 'Centaur Battle Armor',
      year: '3136',
      type: 'IS Level 3',
      motion_type: 'Leg',
      cruiseMP: '2',
      jumpingMP: '0',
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

    const facts = deriveBattleArmorSourceMass(doc);
    expect(facts.unresolved).toEqual([]);
    expect(facts.quantities.weightExact).toBeCloseTo(5.98, 12);
    expect(facts.terms['trooper.0.getWeightStructure']).toBeCloseTo(0.38, 12);
    expect(facts.terms['trooper.0.getWeightArmor']).toBeCloseTo(0.42, 12);
    expect(facts.terms['trooper.0.getWeightMiscEquip']).toBeCloseTo(0.03, 12);
    expect(facts.terms['trooper.0.getWeightWeapon']).toBeCloseTo(0.575, 12);
    expect(facts.terms['trooper.0.getWeightAmmo']).toBeCloseTo(0.09, 12);
  });

  it('handles CLBAMyomerBooster (0.250/3) and records exact trooper rounding (Buraq Fast BA Sqd4)', () => {
    // mm-data 50f7efef: data/mekfiles/battlearmor/3145/Clans/Buraq Fast BA (HK) (Sqd4).blk
    const doc = parseBlk({
      Name: 'Buraq Fast Battle Armor',
      year: '3104',
      type: 'Clan Level 3',
      motion_type: 'Leg',
      cruiseMP: '5',
      jumpingMP: '0',
      armor_type: '28',
      armor_tech: '2',
      armor: '7',
      'Trooper Count': '4',
      weightclass: '2',
      chassis: 'quad',
      'Point Equipment': [
        'CLBAMyomerBooster:Body',
        'BASearchlight:Body',
        'CLImprovedSensors:Body',
        'Machine Gun (Bearhunter AC):Body',
      ].join('\n'),
    });

    const facts = deriveBattleArmorSourceMass(doc);
    expect(facts.unresolved).toEqual([]);
    expect(facts.quantities).toEqual({
      weightDesign: 4,
      armorPoints: 28,
      weightExact: 3.312,
      weightRounded: 3.312,
    });
    expect(facts.terms['trooper.0.getWeightMiscEquip']).toBeCloseTo(
      0.25 / 3 + 0.005 + 0.045,
      12,
    );
    expect(facts.terms['trooper.0.rounding']).toBeCloseTo(
      0.828 - (0.37 + 0.175 + 0.25 / 3 + 0.005 + 0.045 + 0.15),
      12,
    );
    // BAMyomerBooster lookup alias resolves identically (MiscType.java:11999).
    const aliasDoc = parseBlk({
      type: 'Clan Level 3',
      motion_type: 'Leg',
      cruiseMP: '5',
      jumpingMP: '0',
      armor_type: '28',
      armor_tech: '2',
      armor: '7',
      'Trooper Count': '4',
      weightclass: '2',
      chassis: 'quad',
      'Point Equipment': 'BAMyomerBooster:Body',
    });
    expect(
      deriveBattleArmorSourceMass(aliasDoc).terms[
        'trooper.0.getWeightMiscEquip'
      ],
    ).toBeCloseTo(0.25 / 3, 12);
  });

  it('computes variable-weight BA misc (Cargo Lifter, Mission Equipment Storage, Mechanical Jump Booster)', () => {
    // Groundhog Exo CEX-205 [CL] (Sqd4): BACargoLifter:SIZE:1.0 -> 0.030 * ceil(1.0 * 2) = 0.060 each.
    const groundhog = parseBlk({
      type: 'IS Level 2',
      motion_type: 'Leg',
      cruiseMP: '3',
      jumpingMP: '0',
      armor_type: '28',
      armor_tech: '-1',
      armor: '2',
      'Trooper Count': '4',
      weightclass: '0',
      chassis: 'biped',
      exoskeleton: 'true',
      'Squad Equipment': [
        'BASearchlight:Body',
        'BACargoLifter:LA:SIZE:1.0',
        'BACargoLifter:RA:SIZE:1.0',
      ].join('\n'),
    });
    const gFacts = deriveBattleArmorSourceMass(groundhog);
    expect(gFacts.unresolved).toEqual([]);
    expect(gFacts.quantities.weightDesign).toBeCloseTo(1.6, 12);
    expect(gFacts.quantities.weightExact).toBeCloseTo(1.42, 12);
    expect(gFacts.terms['trooper.0.getWeightMiscEquip']).toBeCloseTo(0.125, 12);

    // Rottweiler BA (Upgrade) (Sqd4): Mission Equipment Storage:Body:SIZE:5.0 -> 0.005.
    const rottweiler = parseBlk({
      type: 'IS Level 2',
      motion_type: 'Leg',
      cruiseMP: '5',
      jumpingMP: '0',
      armor_type: '31',
      armor_tech: '1',
      armor: '7',
      'Trooper Count': '4',
      weightclass: '2',
      chassis: 'quad',
      'Squad Equipment': [
        'ISBARemoteSensorDispenser:Body',
        'Mission Equipment Storage:Body:SIZE:5.0',
      ].join('\n'),
    });
    const rFacts = deriveBattleArmorSourceMass(rottweiler);
    expect(rFacts.unresolved).toEqual([]);
    expect(rFacts.terms['trooper.0.getWeightMiscEquip']).toBeCloseTo(0.045, 12);

    // Sea Fox Amphibious Armor (Sqd4): BAMechanicalJumpBooster (Light -> 0.05) + UMU (Light -> 0.045/MP).
    const seaFox = parseBlk({
      type: 'Mixed (IS Chassis) Experimental',
      motion_type: 'UMU',
      cruiseMP: '2',
      jumpingMP: '3',
      armor_type: '31',
      armor_tech: '1',
      armor: '5',
      'Trooper Count': '4',
      weightclass: '1',
      chassis: 'biped',
      'Squad Equipment': [
        'BACuttingTorch:RA',
        'ISBASRM1OS:LA',
        'CLBALightMG:Body',
        'BAExtendedLifeSupport:Body',
        'BAMechanicalJumpBooster:Body',
        'BAArmoredGlove:RA',
        'BAArmoredGlove:LA',
        'InfantryAssaultRifle:APM:RA',
        'IS BA Stealth (Basic):RA',
        'IS BA Stealth (Basic):Body',
        'IS BA Stealth (Basic):Body',
      ].join('\n'),
      slotless_equipment: 'BAUMU',
    });
    const sFacts = deriveBattleArmorSourceMass(seaFox);
    expect(sFacts.unresolved).toEqual([]);
    expect(sFacts.quantities.weightExact).toBeCloseTo(2.98, 12);
    expect(sFacts.terms['trooper.0.getWeightStructure']).toBeCloseTo(0.265, 12);
    expect(sFacts.terms['trooper.0.getWeightMiscEquip']).toBeCloseTo(0.08, 12);
    expect(sFacts.terms['trooper.0.getWeightWeapon']).toBeCloseTo(0.125, 12);
  });

  it('derives VTOL and UMU secondary motive system weights (Sylph & Undine)', () => {
    // Sylph BA (Sqd4): Clan Light VTOL 5 -> 0.15 + 5 * 0.040 = 0.35.
    const sylph = parseBlk({
      type: 'Clan Level 3',
      motion_type: 'VTOL',
      cruiseMP: '1',
      jumpingMP: '5',
      armor_type: '28',
      armor_tech: '2',
      armor: '5',
      'Trooper Count': '4',
      weightclass: '1',
      chassis: 'biped',
      'Point Equipment': [
        'CLBAMicroPulseLaser:RA',
        'CLBAMicroBomb:Body',
        'BABattleClaw:LA',
      ].join('\n'),
      slotless_equipment: 'BAVTOL',
    });
    const sylphFacts = deriveBattleArmorSourceMass(sylph);
    expect(sylphFacts.unresolved).toEqual([]);
    expect(sylphFacts.quantities.weightExact).toBeCloseTo(3, 12);
    expect(sylphFacts.terms['trooper.0.getWeightStructure']).toBeCloseTo(
      0.35,
      12,
    );

    // Undine BA (Sqd4): Clan Medium UMU 3 -> 0.25 + 3 * 0.085 = 0.505.
    const undine = parseBlk({
      type: 'Clan Level 2',
      motion_type: 'UMU',
      cruiseMP: '1',
      jumpingMP: '3',
      armor_type: '28',
      armor_tech: '2',
      armor: '8',
      'Trooper Count': '4',
      weightclass: '2',
      chassis: 'biped',
      'Point Equipment': [
        'CLBAERMicroLaser:RA',
        'CLBALRM5 (OS):Body',
        'BABattleClaw:RA',
        'BASearchlight:Body',
      ].join('\n'),
      slotless_equipment: 'BAUMU',
    });
    const undineFacts = deriveBattleArmorSourceMass(undine);
    expect(undineFacts.unresolved).toEqual([]);
    expect(undineFacts.quantities.weightExact).toBeCloseTo(4, 12);
    expect(undineFacts.terms['trooper.0.getWeightStructure']).toBeCloseTo(
      0.505,
      12,
    );
  });

  it('follows TestBattleArmor 0-based trooper loop and MOUNT_LOC_NONE personal-mount filter (Fa Shih Sqd4)', () => {
    // mm-data 50f7efef: data/mekfiles/battlearmor/3058Uu/Fa Shih BA [Flamer] (Sqd4).blk
    // TestBattleArmor.java:1176-1186, :1310: i=0 sees LOC_SQUAD only; i=1..3 see Squad + Trooper i;
    // Trooper 4 is outside 0..squadSize-1.
    const faShih = parseBlk({
      type: 'IS Level 3',
      motion_type: 'Jump',
      cruiseMP: '1',
      jumpingMP: '3',
      armor_type: '28',
      armor_tech: '3',
      armor: '7',
      'Trooper Count': '4',
      weightclass: '2',
      chassis: 'biped',
      'Squad Equipment': [
        'CLBAFlamer:RA',
        'BA-Magnetic Clamp:Body',
        'BAAPMount:LA',
        'InfantryAssaultRifle:APM:LA',
        'BABasicManipulatorMineClearance:LA',
        'BABasicManipulatorMineClearance:RA',
      ].join('\n'),
      'Trooper 1 Equipment': 'ISBAMineDispenser:Body',
      'Trooper 2 Equipment': 'ISBAMineDispenser:Body',
      'Trooper 3 Equipment': 'ISBAMineDispenser:Body',
      'Trooper 4 Equipment': 'ISBAMineDispenser:Body',
      slotless_equipment: 'BAJumpJet',
    });
    const facts = deriveBattleArmorSourceMass(faShih);
    expect(facts.unresolved).toEqual([]);
    expect(facts.quantities.weightExact).toBeCloseTo(3.71, 12);
    expect(facts.terms['trooper.0.getWeightMiscEquip']).toBeCloseTo(0.065, 12);
    expect(facts.terms['trooper.1.getWeightMiscEquip']).toBeCloseTo(0.115, 12);
    expect(facts.terms['trooper.2.getWeightMiscEquip']).toBeCloseTo(0.115, 12);
    expect(facts.terms['trooper.3.getWeightMiscEquip']).toBeCloseTo(0.115, 12);

    // Personal mount without :Body/:LA/:RA/:TU (MOUNT_LOC_NONE) is skipped (TestBattleArmor.java:1183-1186).
    const unmountedPersonal = parseBlk({
      type: 'IS Level 3',
      motion_type: 'Leg',
      cruiseMP: '1',
      jumpingMP: '0',
      armor_type: '28',
      armor_tech: '3',
      armor: '2',
      'Trooper Count': '2',
      weightclass: '1',
      chassis: 'biped',
      'Squad Equipment': 'BASearchlight',
      'Trooper 1 Equipment': 'ISBAMineDispenser',
    });
    const upFacts = deriveBattleArmorSourceMass(unmountedPersonal);
    expect(upFacts.terms['trooper.0.getWeightMiscEquip']).toBeCloseTo(
      0.005,
      12,
    );
    expect(upFacts.terms['trooper.1.getWeightMiscEquip']).toBeCloseTo(
      0.005,
      12,
    );
  });

  it('handles clan_exo_without_harjel and rejects illegal non-Clan usage with explicit gap', () => {
    const clanExoNoHarjel = parseBlk({
      type: 'Clan Level 2',
      motion_type: 'Leg',
      cruiseMP: '1',
      jumpingMP: '0',
      armor_type: '28',
      armor_tech: '2',
      armor: '2',
      'Trooper Count': '5',
      weightclass: '0',
      chassis: 'biped',
      exoskeleton: 'true',
      clan_exo_without_harjel: 'true',
    });
    const facts = deriveBattleArmorSourceMass(clanExoNoHarjel);
    // Uses IS PA(L) chassis 0.08 instead of Clan 0.13 (TestBattleArmor.java:466-470).
    expect(facts.terms['trooper.0.getWeightStructure']).toBeCloseTo(0.08, 12);

    const illegal = parseBlk({
      type: 'IS Level 2',
      motion_type: 'Leg',
      cruiseMP: '1',
      jumpingMP: '0',
      armor_type: '28',
      armor_tech: '1',
      armor: '2',
      'Trooper Count': '4',
      weightclass: '0',
      chassis: 'biped',
      exoskeleton: 'true',
      clan_exo_without_harjel: 'true',
    });
    const badFacts = deriveBattleArmorSourceMass(illegal);
    expect(badFacts.unavailable).toMatch(/clan_exo_without_harjel/i);
    expect(badFacts.quantities).toEqual({});
  });

  it('handles armor_tech normalization and opposite-side ArmorType.of fallback', () => {
    // Non-mixed Clan suit with armor_type 28 (TechBase.ALL) and armor_tech 3 (T_IS_TW_ALL):
    // BLKFile.java:1965-1989 normalizes to Clan -> 0.025 t/pt.
    const clanNormalized = parseBlk({
      type: 'Clan Level 2',
      motion_type: 'Leg',
      cruiseMP: '1',
      armor_type: '28',
      armor_tech: '3',
      armor: '4',
      'Trooper Count': '5',
      weightclass: '2',
      chassis: 'biped',
    });
    expect(
      deriveBattleArmorSourceMass(clanNormalized).terms[
        'trooper.0.getWeightArmor'
      ],
    ).toBeCloseTo(0.1, 12);

    // Mixed Clan chassis with IS Standard armor_tech 1 keeps IS 0.050 t/pt (not normalized when mixed).
    const mixedIS = parseBlk({
      type: 'Mixed (Clan Chassis) Advanced',
      motion_type: 'Leg',
      cruiseMP: '1',
      armor_type: '28',
      armor_tech: '1',
      armor: '4',
      'Trooper Count': '5',
      weightclass: '2',
      chassis: 'biped',
    });
    expect(
      deriveBattleArmorSourceMass(mixedIS).terms['trooper.0.getWeightArmor'],
    ).toBeCloseTo(0.2, 12);

    // IS suit with Clan-only Fire Resistant armor (35) falls back to Clan 0.030 t/pt (ArmorType.java:77-79).
    const fallback = parseBlk({
      type: 'IS Level 3',
      motion_type: 'Leg',
      cruiseMP: '1',
      armor_type: '35',
      armor_tech: '1',
      armor: '10',
      'Trooper Count': '4',
      weightclass: '2',
      chassis: 'biped',
    });
    expect(
      deriveBattleArmorSourceMass(fallback).terms['trooper.0.getWeightArmor'],
    ).toBeCloseTo(0.3, 12);

    // armor_tech_level takes precedence over armor_tech (BLKFile.java:1951-1954).
    const techLevelOverride = parseBlk({
      type: 'Mixed (IS Chassis) Advanced',
      motion_type: 'Leg',
      cruiseMP: '1',
      armor_type: '28',
      armor_tech: '1',
      armor_tech_level: '2',
      armor: '4',
      'Trooper Count': '4',
      weightclass: '2',
      chassis: 'biped',
    });
    expect(
      deriveBattleArmorSourceMass(techLevelOverride).terms[
        'trooper.0.getWeightArmor'
      ],
    ).toBeCloseTo(0.1, 12);

    // Optional armor_type defaults to 28 (BattleArmor.java:328) and jumpingMP defaults to 0.
    const defaultsDoc = parseBlk({
      type: 'Clan Level 2',
      motion_type: 'Leg',
      cruiseMP: '1',
      armor: '4',
      'Trooper Count': '5',
      weightclass: '2',
      chassis: 'biped',
      slotless_equipment: 'BASearchlight',
    });
    const defFacts = deriveBattleArmorSourceMass(defaultsDoc);
    expect(defFacts.terms['trooper.0.getWeightStructure']).toBeCloseTo(
      0.25,
      12,
    );
    expect(defFacts.terms['trooper.0.getWeightArmor']).toBeCloseTo(0.1, 12);
    // slotless_equipment lives at LOC_NONE (-1) and adds 0 to getWeightMiscEquip.
    expect(defFacts.terms['trooper.0.getWeightMiscEquip']).toBe(0);
  });

  it('isolates per-trooper unresolved equipment and rejects unhandled variable-weight items', () => {
    const partialUnresolved = parseBlk({
      type: 'IS Level 2',
      motion_type: 'Leg',
      cruiseMP: '1',
      armor_type: '28',
      armor_tech: '1',
      armor: '4',
      'Trooper Count': '3',
      weightclass: '1',
      chassis: 'biped',
      'Squad Equipment': 'BASearchlight:Body',
      'Trooper 2 Equipment': 'UnknownTrooperModule:Body',
    });
    const pFacts = deriveBattleArmorSourceMass(partialUnresolved);
    expect(pFacts.terms['trooper.0.getWeightMiscEquip']).toBeCloseTo(0.005, 12);
    expect(pFacts.terms['trooper.1.getWeightMiscEquip']).toBeCloseTo(0.005, 12);
    expect(pFacts.terms['trooper.2.getWeightMiscEquip']).toBeUndefined();
    expect(pFacts.termGaps['trooper.2.getWeightMiscEquip']).toMatch(
      /UnknownTrooperModule/,
    );
    expect(pFacts.quantities.weightExact).toBeUndefined();
    expect(pFacts.quantities.weightDesign).toBeCloseTo(2.25, 12);

    // Unhandled variable-weight item (non-BA MASC) must emit an explicit gap, never 0.
    const varWeight = parseBlk({
      type: 'IS Level 2',
      motion_type: 'Leg',
      cruiseMP: '1',
      armor_type: '28',
      armor_tech: '1',
      armor: '4',
      'Trooper Count': '4',
      weightclass: '2',
      chassis: 'biped',
      'Squad Equipment': 'ISMASC:Body',
    });
    const vFacts = deriveBattleArmorSourceMass(varWeight);
    expect(vFacts.unresolved).toEqual([
      expect.stringMatching(/variable-weight/i),
    ]);
    expect(vFacts.terms['trooper.0.getWeightMiscEquip']).toBeUndefined();
    expect(vFacts.quantities.weightExact).toBeUndefined();
  });

  it('exposes explicit gaps without guessing or false zeros on unresolved equipment, ammo, armor, or headers', () => {
    // Unresolved equipment: design mass and armor points still derive, but affected trooper terms and totals stay absent.
    const unknownEquip = parseBlk({
      type: 'IS Level 2',
      motion_type: 'Leg',
      cruiseMP: '1',
      armor_type: '28',
      armor_tech: '1',
      armor: '4',
      'Trooper Count': '4',
      weightclass: '1',
      chassis: 'biped',
      'Squad Equipment': 'NonexistentBACannon:RA',
    });
    const uFacts = deriveBattleArmorSourceMass(unknownEquip);
    expect(uFacts.quantities.weightDesign).toBe(3);
    expect(uFacts.quantities.armorPoints).toBe(16);
    expect(uFacts.quantities.weightExact).toBeUndefined();
    expect(uFacts.quantities.weightRounded).toBeUndefined();
    expect(uFacts.weightTotal).toBeUndefined();
    expect(uFacts.quantityGaps.weightExact).toBeDefined();
    expect(uFacts.quantityGaps.weightRounded).toBeDefined();
    expect(uFacts.unresolved).toEqual([
      expect.stringContaining('NonexistentBACannon'),
    ]);
    expect(uFacts.terms['trooper.0.getWeightStructure']).toBeCloseTo(0.1, 12);
    expect(uFacts.terms['trooper.0.getWeightArmor']).toBeCloseTo(0.2, 12);
    expect(uFacts.terms['trooper.0.getWeightWeapon']).toBeUndefined();
    expect(uFacts.terms['trooper.0.getWeightMiscEquip']).toBeUndefined();
    expect(uFacts.terms['trooper.0.rounding']).toBeUndefined();

    // Missing :ShotsN# on ammo -> explicit gap, never 0.
    const missingShots = parseBlk({
      type: 'Clan Level 2',
      motion_type: 'Leg',
      cruiseMP: '1',
      armor_type: '28',
      armor_tech: '2',
      armor: '4',
      'Trooper Count': '4',
      weightclass: '2',
      chassis: 'biped',
      'Point Equipment': 'BA-SRM2 Ammo:Body',
    });
    const msFacts = deriveBattleArmorSourceMass(missingShots);
    expect(msFacts.unresolved.length).toBeGreaterThan(0);
    expect(msFacts.terms['trooper.0.getWeightAmmo']).toBeUndefined();
    expect(msFacts.quantities.weightExact).toBeUndefined();

    // Unsupported armor_type -> explicit gap on armor and totals, structure still derived.
    const badArmor = parseBlk({
      type: 'IS Level 2',
      motion_type: 'Leg',
      cruiseMP: '1',
      armor_type: '999',
      armor: '4',
      'Trooper Count': '4',
      weightclass: '1',
      chassis: 'biped',
    });
    const baFacts = deriveBattleArmorSourceMass(badArmor);
    expect(baFacts.quantities.weightDesign).toBe(3);
    expect(baFacts.quantities.armorPoints).toBe(16);
    expect(baFacts.terms['trooper.0.getWeightStructure']).toBeCloseTo(0.1, 12);
    expect(baFacts.terms['trooper.0.getWeightArmor']).toBeUndefined();
    expect(baFacts.termGaps['trooper.0.getWeightArmor']).toMatch(/armor_type/i);
    expect(baFacts.quantities.weightExact).toBeUndefined();

    // VTOL on Heavy (weightClass 3 > max VTOL index 2) -> explicit gap on structure.
    const vtolHeavy = parseBlk({
      type: 'IS Level 2',
      motion_type: 'VTOL',
      cruiseMP: '1',
      jumpingMP: '2',
      armor_type: '28',
      armor: '4',
      'Trooper Count': '4',
      weightclass: '3',
      chassis: 'biped',
    });
    const vhFacts = deriveBattleArmorSourceMass(vtolHeavy);
    expect(vhFacts.terms['trooper.0.getWeightStructure']).toBeUndefined();
    expect(vhFacts.termGaps['trooper.0.getWeightStructure']).toMatch(/vtol/i);
    expect(vhFacts.quantities.weightExact).toBeUndefined();

    // Missing required Trooper Count -> explicit gaps everywhere, never defaults to 4.
    const noCount = parseBlk({
      type: 'IS Level 2',
      motion_type: 'Leg',
      cruiseMP: '1',
      armor_type: '28',
      armor: '4',
      weightclass: '1',
      chassis: 'biped',
    });
    const ncFacts = deriveBattleArmorSourceMass(noCount);
    expect(ncFacts.quantities.weightDesign).toBeUndefined();
    expect(ncFacts.quantities.armorPoints).toBeUndefined();
    expect(ncFacts.quantityGaps.weightDesign).toMatch(/trooper count/i);
    expect(ncFacts.quantityGaps.armorPoints).toMatch(/trooper count/i);

    // Non-BattleArmor unitType -> explicit unavailable.
    const tankDoc = parser.parse(
      [
        '<UnitType>\nTank\n</UnitType>',
        '<Name>\nFixture Tank\n</Name>',
        '<Tonnage>\n50\n</Tonnage>',
        '<year>\n3050\n</year>',
      ].join('\n'),
    );
    if (!tankDoc.success) throw new Error('tank fixture failed');
    const tankFacts = deriveBattleArmorSourceMass(tankDoc.data.document);
    expect(tankFacts.unavailable).toMatch(/BattleArmor/i);
    expect(tankFacts.quantities).toEqual({});
  });

  it('exposes exact rounding and structure helpers matching pinned Java', () => {
    expect(deriveFromBarrel).toBe(deriveBattleArmorSourceMass);
    // 0.075 * 0.75 = 0.05625: NEXT_KG ceils to 0.057 (NEAREST_KG would wrongly give 0.056).
    expect(ceilComponentTons(0.075 * 0.75, 'kilogram')).toBe(0.057);
    expect(ceilComponentTons(0.325 * 0.75, 'kilogram')).toBe(0.244);
    expect(ceilComponentTons(0.14 * 0.4, 'kilogram')).toBe(0.056);
    expect(roundWeightToNearestKg(0.8283333333333334)).toBe(0.828);
    // Verify end-to-end on a :DWP weapon with <0.5 kg remainder (CLBALightMG 0.075 t * 0.75 = 0.05625 -> 0.057).
    const dwpCeilDoc = parseBlk({
      type: 'Clan Level 2',
      motion_type: 'Leg',
      cruiseMP: '1',
      armor_type: '28',
      armor_tech: '2',
      armor: '4',
      'Trooper Count': '4',
      weightclass: '2',
      chassis: 'biped',
      'Point Equipment': 'ISDetachableWeaponPack:RA\nCLBALightMG:DWP',
    });
    expect(
      deriveBattleArmorSourceMass(dwpCeilDoc).terms[
        'trooper.0.getWeightWeapon'
      ],
    ).toBeCloseTo(0.057, 12);
    expect(
      computeBattleArmorStructureWeightTons({
        isClanChassis: true,
        clanExoWithoutHarJel: false,
        weightClass: 2,
        isQuad: false,
        cruiseMP: 1,
        jumpingMP: 3,
        motionMode: 'INF_JUMP',
      }),
    ).toBeCloseTo(0.4, 12);
  });
});
