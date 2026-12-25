/**
 * Focused BLK export fidelity, round-trip, edit-preservation, and refusal tests.
 *
 * Exercises both:
 * 1. Actual BLK -> native handler parse -> BlkExportService.export -> reopen
 *    (unedited and edited native objects, verifying no raw-source substitution).
 * 2. Current canonical JSON catalog units -> editor mapper -> export -> reopen
 *    (unedited and edited store states).
 * 3. Explicit refusal of unsupported facts instead of silent dropping.
 */

import fs from 'node:fs';
import path from 'node:path';

import type { IUnitContract } from '@/types/contracts';

import {
  getBlkExportService,
  type ExportableBlkUnit,
} from '@/services/conversion/BlkExportServiceCore';
import { BlkParserService } from '@/services/conversion/BlkParserService';
import { AerospaceUnitHandler } from '@/services/units/handlers/AerospaceUnitHandler';
import { BattleArmorUnitHandler } from '@/services/units/handlers/BattleArmorUnitHandler';
import { FixedWingSupportUnitHandler } from '@/services/units/handlers/FixedWingSupportUnitHandler';
import { InfantryUnitHandler } from '@/services/units/handlers/InfantryUnitHandler';
import { ProtoMechUnitHandler } from '@/services/units/handlers/ProtoMechUnitHandler';
import { SmallCraftUnitHandler } from '@/services/units/handlers/SmallCraftUnitHandler';
import { SupportVehicleUnitHandler } from '@/services/units/handlers/SupportVehicleUnitHandler';
import { VehicleUnitHandler } from '@/services/units/handlers/VehicleUnitHandler';
import { VTOLUnitHandler } from '@/services/units/handlers/VTOLUnitHandler';
import {
  mapAerospaceDefinitionToState,
  type AerospaceDefinition,
} from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { mapBattleArmorDefinitionToState } from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import {
  AerospaceLocation,
  BattleArmorLocation,
  VehicleLocation,
  VTOLLocation,
} from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import {
  AerospaceCockpitType,
  AerospaceEngineType,
  AerospaceSubType,
} from '@/types/unit/AerospaceInterfaces';
import {
  AerospaceMotionType,
  GroundMotionType,
  SquadMotionType,
} from '@/types/unit/BaseUnitInterfaces';
import { BAArmorType } from '@/types/unit/BattleArmorInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { BayType } from '@/types/unit/CapitalShipInterfaces';
import { InfantryMotive } from '@/types/unit/InfantryInterfaces';
import { InfantrySpecialization } from '@/types/unit/PersonnelInterfaces';
import { createDefaultInfantryState } from '@/unit-editor/infantryState';
import { computeFixedWingSupportWeight } from '@/utils/construction/aerospace/fixedWingSupportWeight';
import { computeAerospaceConstructionMass } from '@/utils/construction/aerospace/sourceMass';
import { deriveBattleArmorSourceMass } from '@/utils/construction/battlearmor/sourceMassAdapter';
import { mapInfantryDefinition } from '@/utils/construction/infantry/libraryMapping';
import { computeInfantrySourceConstruction } from '@/utils/construction/infantry/sourceWeight';
import { computeSupportVehicleWeight } from '@/utils/construction/vehicle/supportWeight';

import {
  createMockAerospaceState,
  createMockBattleArmorState,
  createMockInfantryState,
  createMockVehicleState,
  createMockVTOLState,
} from './BlkExportService.test-helpers';

const ROOT = process.cwd();
const parser = new BlkParserService();
const exporter = getBlkExportService();

function readJson<T>(relativePath: string): T {
  return JSON.parse(
    fs.readFileSync(path.join(ROOT, relativePath), 'utf8'),
  ) as T;
}

function readFwsFixtureBlk(pathSuffix: string): string {
  const fixture = readJson<{ rows: Array<{ path: string; content: string }> }>(
    'packages/engine/src/services/units/handlers/__tests__/fixtures/fixed-wing-support.json',
  );
  const row = fixture.rows.find((entry) => entry.path.endsWith(pathSuffix));
  if (!row) throw new Error(`Missing FWS fixture ${pathSuffix}`);
  return row.content;
}

function parseBlkOrThrow(content: string) {
  const parsed = parser.parse(content);
  if (!parsed.success) {
    throw new Error(`BLK parse failed: ${parsed.error.errors.join('; ')}`);
  }
  return parsed.data.document;
}

function exportOrThrow(unit: ExportableBlkUnit): string {
  const result = exporter.export(unit);
  if (!result.success || !result.content) {
    throw new Error(`BLK export failed: ${result.errors.join('; ')}`);
  }
  return result.content;
}

describe('BLK export fidelity — Aerospace, FWS & SmallCraft', () => {
  it('preserves all 12 Fuselage mounts and exact 90t mass on canonical Ahab AHB-443', () => {
    const def = readJson<AerospaceDefinition>(
      'public/data/units/aerospace/Ahab AHB-443.json',
    );
    const state = mapAerospaceDefinitionToState(def);
    const blk = exportOrThrow(state);

    expect(blk).toContain('<Fuselage Equipment>');
    expect(blk).toContain('IS Ammo LRM-20');
    expect(blk).toContain('ISNarc Pods');
    expect(blk).toContain('<cockpit_type>\n0\n</cockpit_type>');

    const reopened = parseBlkOrThrow(blk);
    expect(reopened.equipmentByLocation['Fuselage']).toHaveLength(12);

    const mass = computeAerospaceConstructionMass(reopened);
    expect(mass?.available).toBe(true);
    if (mass?.available) {
      expect(mass.rounded).toBe(90);
      expect(mass.terms.getWeightAmmo).toBe(12);
    }
  });

  it('respects edited aerospaceEngineType even when legacy engineType stays stale', () => {
    const state = createMockAerospaceState({
      isModified: true,
      engineType: createMockAerospaceState().engineType,
      aerospaceEngineType: AerospaceEngineType.XL,
      cockpitType: AerospaceCockpitType.SMALL,
    });
    const blk = exportOrThrow(state);
    const reopened = parseBlkOrThrow(blk);
    expect(reopened.engineType).toBe(2);
    expect(reopened.cockpitType).toBe(1);
  });

  it('round-trips actual King Karnov Transport KC-6.blk through FixedWingSupportUnitHandler (unedited and edited)', () => {
    const rawBlk = readFwsFixtureBlk('King Karnov Transport KC-6.blk');
    const handler = new FixedWingSupportUnitHandler();
    const initialDoc = parseBlkOrThrow(rawBlk);
    const parsed = handler.parse(initialDoc);
    expect(parsed.success).toBe(true);
    const nativeUnit = parsed.data!.unit;

    // Unedited native FWS round-trip
    const exported = exportOrThrow(nativeUnit);
    expect(exported).toContain('<UnitType>\nFixedWingSupport\n</UnitType>');
    expect(exported).toContain('<Body Equipment>');
    expect(exported).toContain('<barrating>\n7\n</barrating>');
    expect(exported).toContain(
      '<structural_tech_rating>\n3\n</structural_tech_rating>',
    );
    expect(exported).toContain(
      '<engine_tech_rating>\n3\n</engine_tech_rating>',
    );
    expect(exported).toContain('<armor_tech_rating>\n3\n</armor_tech_rating>');
    expect(exported).toContain('cargobay:59.5:1:1::-1:0');

    const reopenedDoc = parseBlkOrThrow(exported);
    const mass = computeFixedWingSupportWeight(reopenedDoc);
    expect(mass.available).toBe(true);
    if (mass.available) {
      expect(mass.rounded).toBe(200);
    }

    // Edited native FWS: must NOT substitute stale nativeAerospaceConstruction values
    const editedNative = {
      ...nativeUnit,
      fuel: 240,
      armorType: 46, // BAR 5 instead of BAR 7 (48)
      armorByArc: { ...nativeUnit.armorByArc, nose: 40 },
      equipment: [
        ...nativeUnit.equipment,
        {
          id: 'added-1',
          equipmentId: 'ISMediumLaser',
          name: 'ISMediumLaser',
          location: AerospaceLocation.NOSE,
        },
      ],
    };
    const editedBlk = exportOrThrow(editedNative);
    const editedDoc = parseBlkOrThrow(editedBlk);
    expect(editedDoc.fuel).toBe(240);
    expect(editedDoc.armorType).toBe(46);
    expect(editedDoc.barRating).toBe(5);
    expect(editedDoc.armor[0]).toBe(40);
    expect(editedDoc.equipmentByLocation['Nose']).toContain('ISMediumLaser');
    expect(editedDoc.equipmentByLocation['Body']).toContain('PropChassisMod');
  });

  it('exports canonical King Karnov Transport KC-6.json so computeFixedWingSupportWeight reopens cleanly at 200t', () => {
    const def = readJson<AerospaceDefinition>(
      'public/data/units/aerospace/King Karnov Transport KC-6.json',
    );
    const state = mapAerospaceDefinitionToState(def);
    const blk = exportOrThrow(state);

    expect(blk).toContain('<UnitType>\nFixedWingSupport\n</UnitType>');
    expect(blk).toContain('<Body Equipment>');
    expect(blk).toContain('<barrating>\n7\n</barrating>');
    expect(blk).toContain(
      '<structural_tech_rating>\n3\n</structural_tech_rating>',
    );
    expect(blk).toContain('<transporters>');

    const reopened = parseBlkOrThrow(blk);
    const mass = computeFixedWingSupportWeight(reopened);
    expect(mass.available).toBe(true);
    if (mass.available) {
      expect(mass.rounded).toBe(200);
    }
  });

  it('exports canonical SmallCraft Aquarius Escort M1 (UnitType.SMALL_CRAFT) with Left Side, Right Side, rear prefix, and AEROSPACE armor', () => {
    const def = readJson<AerospaceDefinition>(
      'public/data/units/aerospace/Aquarius Escort M1.json',
    );
    const state = mapAerospaceDefinitionToState(def);
    expect(state.unitType).toBe(UnitType.SMALL_CRAFT);

    const blk = exportOrThrow(state);
    expect(blk).toContain('<UnitType>\nSmallCraft\n</UnitType>');
    expect(blk).toContain('<motion_type>\nAerodyne\n</motion_type>');
    expect(blk).toContain('<Left Side Equipment>');
    expect(blk).toContain('<Right Side Equipment>');
    expect(blk).toContain('(R) ISERMediumLaser');
    expect(blk).toContain('<armor_type>\n41\n</armor_type>');

    const reopenedDoc = parseBlkOrThrow(blk);
    const reloaded = new SmallCraftUnitHandler().parse(reopenedDoc);
    expect(reloaded.success).toBe(true);
    expect(reloaded.data!.unit.armorByArc.nose).toBe(183);
  });

  it('round-trips actual Spheroid SmallCraft BLK with Hull equipment, crew, and lifeboats (unedited and edited)', () => {
    const rawBlk = `<BlockVersion>\n1\n</BlockVersion>
<Version>\nMAM0\n</Version>
<UnitType>\nSmallCraft\n</UnitType>
<Name>\nSpherical Shuttle\n</Name>
<Model>\nSS-1\n</Model>
<year>\n3055\n</year>
<type>\nIS Level 2\n</type>
<motion_type>\nSpheroid\n</motion_type>
<Tonnage>\n100\n</Tonnage>
<SafeThrust>\n3\n</SafeThrust>
<structural_integrity>\n5\n</structural_integrity>
<heatsinks>\n10\n</heatsinks>
<sink_type>\n0\n</sink_type>
<fuel>\n160\n</fuel>
<armor_type>\n41\n</armor_type>
<armor_tech_level>\n1\n</armor_tech_level>
<armor>\n20\n16\n16\n12\n</armor>
<Nose Equipment>\nISMediumLaser\n</Nose Equipment>
<Hull Equipment>\nISSmallLaser\n</Hull Equipment>
<transporters>\ncargobay:10.0:1:1::-1:0\n</transporters>
<crew>\n4\n</crew>
<passengers>\n6\n</passengers>
<life_boat>\n1\n</life_boat>
<escape_pod>\n2\n</escape_pod>`;

    const handler = new SmallCraftUnitHandler();
    const nativeUnit = handler.parse(parseBlkOrThrow(rawBlk)).data!.unit;
    const exported = exportOrThrow(nativeUnit);
    const reopened = parseBlkOrThrow(exported);
    expect(reopened.motionType).toBe('Spheroid');
    expect(reopened.equipmentByLocation['Hull']).toEqual(['ISSmallLaser']);
    expect(reopened.crew).toBe(4);
    expect(reopened.passengers).toBe(6);
    expect(reopened.lifeBoat).toBe(1);
    expect(reopened.escapePod).toBe(2);
    expect(reopened.transporters).toContain('cargobay:10.0:1:1::-1:0');

    // Edited native SmallCraft: flip to Aerodyne and edit hull equipment
    const edited = {
      ...nativeUnit,
      motionType: AerospaceMotionType.AERODYNE,
      lifeBoats: 0,
      equipment: [
        ...nativeUnit.equipment,
        {
          id: 'm-new',
          equipmentId: 'ISLargeLaser',
          name: 'ISLargeLaser',
          location: 'Hull',
        },
      ],
    };
    const editedReopened = parseBlkOrThrow(exportOrThrow(edited));
    expect(editedReopened.motionType).toBe('Aerodyne');
    expect(editedReopened.lifeBoat).toBe(0);
    expect(editedReopened.equipmentByLocation['Hull']).toContain(
      'ISLargeLaser',
    );
  });

  it('round-trips actual ASF BLK with Fuselage equipment through AerospaceUnitHandler (unedited and edited)', () => {
    const rawBlk = `<BlockVersion>\n1\n</BlockVersion>
<Version>\nMAM0\n</Version>
<UnitType>\nAeroSpaceFighter\n</UnitType>
<Name>\nProbe Fighter\n</Name>
<Model>\nPF-1\n</Model>
<year>\n3050\n</year>
<type>\nIS Level 2\n</type>
<Tonnage>\n50\n</Tonnage>
<SafeThrust>\n6\n</SafeThrust>
<cockpit_type>\n1\n</cockpit_type>
<engine_type>\n0\n</engine_type>
<heatsinks>\n12\n</heatsinks>
<sink_type>\n1\n</sink_type>
<fuel>\n400\n</fuel>
<armor_type>\n0\n</armor_type>
<armor_tech_level>\n1\n</armor_tech_level>
<armor>\n40\n30\n30\n20\n</armor>
<Nose Equipment>\nISLargeLaser\n</Nose Equipment>
<Fuselage Equipment>\nIS Ammo SRM-6\n</Fuselage Equipment>`;
    const handler = new AerospaceUnitHandler();
    const nativeUnit = handler.parse(parseBlkOrThrow(rawBlk)).data!.unit;
    const reopened = parseBlkOrThrow(exportOrThrow(nativeUnit));
    expect(reopened.cockpitType).toBe(1);
    expect(reopened.equipmentByLocation['Fuselage']).toEqual(['IS Ammo SRM-6']);

    const edited = {
      ...nativeUnit,
      cockpitType: AerospaceCockpitType.STANDARD,
      armorByArc: { ...nativeUnit.armorByArc, aft: 24 },
    };
    const editedDoc = parseBlkOrThrow(exportOrThrow(edited));
    expect(editedDoc.cockpitType).toBe(0);
    expect(editedDoc.armor[3]).toBe(24);
  });
});

describe('BLK export fidelity — Vehicles, VTOL & Support Vehicles', () => {
  it('exports canonical Apple-Churchill Surveillance VTOL as SupportVTOL with BAR 5, tech ratings, and transporters', () => {
    const def = readJson<IUnitContract>(
      'public/data/units/vehicles/Apple-Churchill Surveillance VTOL.json',
    );
    const state = mapToVehicleState(def);
    const blk = exportOrThrow(state);

    expect(blk).toContain('<UnitType>\nSupportVTOL\n</UnitType>');
    expect(blk).toContain('<barrating>\n5\n</barrating>');
    expect(blk).toContain('<armor_type>\n46\n</armor_type>');
    expect(blk).toContain(
      '<structural_tech_rating>\n3\n</structural_tech_rating>',
    );
    expect(blk).toContain('<engine_tech_rating>\n3\n</engine_tech_rating>');
    expect(blk).toContain('<armor_tech_rating>\n3\n</armor_tech_rating>');
    expect(blk).toContain(
      '<transporters>\ncargobay:0.5:1:1::-1:0\n</transporters>',
    );

    const reopened = parseBlkOrThrow(blk);
    const reloaded = new SupportVehicleUnitHandler().parse(reopened);
    expect(reloaded.success).toBe(true);
    expect(reloaded.data!.unit.barRating).toBe(5);
    expect(reloaded.data!.unit.structuralTechRating).toBe(3);
    expect(reloaded.data!.unit.motionType).toBe(GroundMotionType.VTOL);
  });

  it('exports canonical dual-turret Arrow IV Assault Vehicle preserving Turret 2 armor and Front/Rear Turret blocks', () => {
    const def = readJson<IUnitContract>(
      'public/data/units/vehicles/Arrow IV Assault Vehicle.json',
    );
    const state = mapToVehicleState(def);
    const blk = exportOrThrow(state);

    expect(blk).toContain('<Rear Turret Equipment>');
    expect(blk).toContain('<Front Turret Equipment>');

    const reopened = parseBlkOrThrow(blk);
    expect(reopened.armor).toEqual([45, 44, 44, 50, 52, 32]);
    expect(reopened.equipmentByLocation['Rear Turret']).toHaveLength(1);
    expect(reopened.equipmentByLocation['Front Turret']).toHaveLength(2);

    const reloaded = new VehicleUnitHandler().parse(reopened);
    expect(reloaded.success).toBe(true);
    expect(reloaded.data!.unit.armorByLocation[VehicleLocation.TURRET]).toBe(
      52,
    );
    expect(reloaded.data!.unit.armorByLocation[VehicleLocation.TURRET_2]).toBe(
      32,
    );
  });

  it('exports canonical VTOL Donar Assault Helicopter preserving Rotor Equipment', () => {
    const def = readJson<IUnitContract>(
      'public/data/units/vehicles/Donar Assault Helicopter (Close Support).json',
    );
    const state = mapToVehicleState(def);
    const blk = exportOrThrow(state);

    expect(blk).toContain('<UnitType>\nVTOL\n</UnitType>');
    expect(blk).toContain('<Rotor Equipment>');

    const reopened = parseBlkOrThrow(blk);
    expect(reopened.equipmentByLocation['Rotor']?.length).toBeGreaterThan(0);

    const reloaded = new VTOLUnitHandler().parse(reopened);
    expect(reloaded.success).toBe(true);
    expect(
      reloaded.data!.unit.equipment.some(
        (eq) => eq.location === VTOLLocation.ROTOR,
      ),
    ).toBe(true);
  });

  it('round-trips actual LargeSupportTank BLK through SupportVehicleUnitHandler (unedited and edited)', () => {
    const rawBlk = `<BlockVersion>\n1\n</BlockVersion>
<Version>\nMAM0\n</Version>
<UnitType>\nLargeSupportTank\n</UnitType>
<Name>\nHeavy Hauler\n</Name>
<Model>\nHH-1\n</Model>
<year>\n3050\n</year>
<type>\nIS Level 2\n</type>
<motion_type>\nTracked\n</motion_type>
<Tonnage>\n120\n</Tonnage>
<cruiseMP>\n3\n</cruiseMP>
<engine_type>\n1\n</engine_type>
<fuel>\n2.5\n</fuel>
<armor_type>\n47\n</armor_type>
<barrating>\n6\n</barrating>
<structural_tech_rating>\n3\n</structural_tech_rating>
<engine_tech_rating>\n3\n</engine_tech_rating>
<armor_tech_rating>\n3\n</armor_tech_rating>
<armor>\n20\n15\n15\n12\n12\n10\n</armor>
<Front Right Equipment>\nISMachineGun\n</Front Right Equipment>
<transporters>\ncargobay:30.0:2:1::-1:0\n</transporters>`;

    const handler = new SupportVehicleUnitHandler();
    const nativeUnit = handler.parse(parseBlkOrThrow(rawBlk)).data!.unit;
    const exported = exportOrThrow(nativeUnit);
    expect(exported).toContain('<UnitType>\nLargeSupportTank\n</UnitType>');
    expect(exported).toContain('<Front Right Equipment>');

    const reopened = parseBlkOrThrow(exported);
    expect(reopened.armor).toEqual([20, 15, 15, 12, 12, 10]);
    expect(reopened.fuel).toBe(2.5);
    const reloaded = handler.parse(reopened);
    expect(reloaded.success).toBe(true);
    expect(computeSupportVehicleWeight(reloaded.data!.unit).total).toBeCloseTo(
      computeSupportVehicleWeight(nativeUnit).total,
      6,
    );

    // Edited native LargeSupportTank
    const edited = {
      ...nativeUnit,
      barRating: 8,
      armorType: 49,
      fuelTonnage: 4,
    };
    const editedDoc = parseBlkOrThrow(exportOrThrow(edited));
    expect(editedDoc.barRating).toBe(8);
    expect(editedDoc.armorType).toBe(49);
    expect(editedDoc.fuel).toBe(4);
  });
});

describe('BLK export fidelity — Battle Armor', () => {
  it('exports canonical Clan Elemental (Fire) [AP Gauss](Sqd5) with <Point Equipment>, qualifiers, and <slotless_equipment> preserving full mass', () => {
    const def = readJson<IUnitContract>(
      'public/data/units/battlearmor/Elemental Battle Armor (Fire) [AP Gauss](Sqd5).json',
    );
    const state = mapBattleArmorDefinitionToState(def);
    const blk = exportOrThrow(state);

    expect(blk).toContain('<Point Equipment>');
    expect(blk).not.toContain('<Squad Equipment>');
    expect(blk).toContain('CLBAAPGaussRifle:RA');
    expect(blk).toContain('CLBASRM2 (OS):Body');
    expect(blk).toContain('BABattleClaw:LA');
    expect(blk).toContain(
      '<slotless_equipment>\nBAJumpJet\n</slotless_equipment>',
    );
    expect(blk).toContain('<armor_tech>\n12\n</armor_tech>');

    const reopened = parseBlkOrThrow(blk);
    const mass = deriveBattleArmorSourceMass(reopened);
    expect(mass.unavailable).toBeUndefined();
    expect(mass.troopers).toHaveLength(5);
    expect(mass.troopers[0].getWeightWeapon).toBeGreaterThan(0);
    expect(mass.troopers[0].getWeightMiscEquip).toBeGreaterThan(0);
  });

  it('respects edited baArmorType when legacy numeric armorType stays stale on Clan BA', () => {
    const def = readJson<IUnitContract>(
      'public/data/units/battlearmor/Elemental Battle Armor (Fire) [AP Gauss](Sqd5).json',
    );
    const state = {
      ...mapBattleArmorDefinitionToState(def),
      baArmorType: BAArmorType.STEALTH_IMPROVED, // code 33 (armorType remains stale 35)
      isModified: true,
    };
    const blk = exportOrThrow(state);
    const reopened = parseBlkOrThrow(blk);
    expect(reopened.armorType).toBe(33);
    expect(reopened.armorTech).toBe(2); // Clan tech, not stale librarySource tech level 12
  });

  it('round-trips actual Clan BA BLK with Trooper 1 Equipment, :DWP/:Shots#, and slotless equipment (unedited and edited)', () => {
    const rawBlk = `<BlockVersion>\n1\n</BlockVersion>
<Version>\nMAM0\n</Version>
<UnitType>\nBattleArmor\n</UnitType>
<Name>\nPoint Test\n</Name>
<Model>\nPT-1\n</Model>
<year>\n3060\n</year>
<type>\nClan Level 2\n</type>
<chassis>\nbiped\n</chassis>
<Trooper Count>\n5\n</Trooper Count>
<weightclass>\n2\n</weightclass>
<motion_type>\nJump\n</motion_type>
<cruiseMP>\n1\n</cruiseMP>
<jumpingMP>\n3\n</jumpingMP>
<armor_type>\n28\n</armor_type>
<armor_tech>\n2\n</armor_tech>
<armor>\n10\n</armor>
<Point Equipment>\nCLBASRM2:Body:DWP\nCLBASRM2Ammo:Body:Shots2#:DWP\n</Point Equipment>
<Trooper 1 Equipment>\nCLBASmallLaser:RA\n</Trooper 1 Equipment>
<slotless_equipment>\nBAJumpJet\n</slotless_equipment>`;

    const handler = new BattleArmorUnitHandler();
    const initialDoc = parseBlkOrThrow(rawBlk);
    const initialMass = deriveBattleArmorSourceMass(initialDoc);
    const nativeUnit = handler.parse(initialDoc).data!.unit;

    const exported = exportOrThrow(nativeUnit);
    const reopened = parseBlkOrThrow(exported);
    const roundTripMass = deriveBattleArmorSourceMass(reopened);

    // BLKFile.java:1499-1519 writes :DWP before :Body.
    expect(reopened.equipmentByLocation['Point']).toContain(
      'CLBASRM2:DWP:Body',
    );
    expect(reopened.equipmentByLocation['Trooper 1']).toContain(
      'CLBASmallLaser:RA',
    );
    expect(reopened.rawTags['slotless_equipment']).toContain('BAJumpJet');
    expect(roundTripMass.weightTotal).toBe(initialMass.weightTotal);

    // Edited native BA: change armorPerTrooper & remove Trooper 1 mount
    const edited = {
      ...nativeUnit,
      armorPerTrooper: 8,
      equipment: nativeUnit.equipment.filter(
        (eq) => eq.unitLocation !== 'Trooper 1',
      ),
    };
    const editedDoc = parseBlkOrThrow(exportOrThrow(edited));
    expect(editedDoc.armor).toEqual([8]);
    expect(editedDoc.equipmentByLocation['Trooper 1']).toBeUndefined();
  });
});

describe('BLK export fidelity — Infantry & ProtoMech', () => {
  it('exports canonical Clan Field Artillery (Arrow IV) preserving Field Guns, Ammo, Troopers Equipment, and exact mass', () => {
    const def = readJson<IUnitContract>(
      'public/data/units/infantry/clan-field-artillery-arrow-iv.json',
    );
    const mapped = mapInfantryDefinition(def);
    const state = { ...createDefaultInfantryState(mapped), ...mapped };

    const blk = exportOrThrow(state);
    expect(blk).toContain('<motion_type>\nTracked\n</motion_type>');
    expect(blk).toContain('<Field Guns Equipment>');
    expect(blk).toContain('CLArrowIV');
    expect(blk).toContain('CLArrowIVAmmo');
    expect(blk).toContain('<Troopers Equipment>');

    const reopened = parseBlkOrThrow(blk);
    const mass = computeInfantrySourceConstruction(reopened);
    expect(mass.available).toBe(true);
    if (mass.available) {
      // 25 tracked troopers (25t) + CLArrowIV (12t) + CLArrowIVAmmo (1t) = 38t
      expect(mass.weightExact).toBe(38);
    }
  });

  it('does not substitute stale librarySource motive/specialization after editing canonical infantry', () => {
    const def = readJson<IUnitContract>(
      'public/data/units/infantry/aa-mechanized-infantry-mechanized-aa-infantry.json',
    );
    const mapped = mapInfantryDefinition(def);
    const edited = {
      ...createDefaultInfantryState(mapped),
      ...mapped,
      motionType: SquadMotionType.JUMP,
      infantryMotive: InfantryMotive.JUMP,
      specialization: InfantrySpecialization.PARATROOPER,
      hasAntiMechTraining: true,
      isModified: true,
    };

    const blk = exportOrThrow(edited);
    const reopened = parseBlkOrThrow(blk);
    expect(reopened.motionType).toBe('Jump');
    expect(reopened.rawTags['specialization']).toBe('512');
    expect(reopened.rawTags['antimek']).toBeUndefined();
    expect(blk).toMatch(/<Troopers Equipment>[^<]*AntiMekGear/);

    const mass = computeInfantrySourceConstruction(reopened);
    expect(mass.available).toBe(true);
    if (mass.available) {
      // 20 troopers * (0.165 jump + 0.05 paratroops + 0.015 anti-mek) = 4.6t
      expect(mass.weightExact).toBeCloseTo(4.6, 6);
    }
  });

  it('round-trips actual Infantry BLK with Field Guns, specialization, antimek, armor flags, and Beast mount (unedited and edited)', () => {
    const rawBlk = `<BlockVersion>\n1\n</BlockVersion>
<Version>\nMAM0\n</Version>
<UnitType>\nInfantry\n</UnitType>
<Name>\nField Gun Platoon\n</Name>
<Model>\nFG-1\n</Model>
<year>\n3050\n</year>
<type>\nIS Level 2\n</type>
<squad_size>\n7\n</squad_size>
<squadn>\n4\n</squadn>
<motion_type>\nLeg\n</motion_type>
<Primary>\nAuto Rifle\n</Primary>
<specialization>\n512\n</specialization>
<antimek>\n4\n</antimek>
<armordivisor>\n1.5\n</armordivisor>
<dest>\ntrue\n</dest>
<Field Guns Equipment>\nISAC2\nISAC2 Ammo\n</Field Guns Equipment>`;

    const handler = new InfantryUnitHandler();
    const initialDoc = parseBlkOrThrow(rawBlk);
    const initialMass = computeInfantrySourceConstruction(initialDoc);
    const nativeUnit = handler.parse(initialDoc).data!.unit;

    const reopened = parseBlkOrThrow(exportOrThrow(nativeUnit));
    const rtMass = computeInfantrySourceConstruction(reopened);
    expect(rtMass.available).toBe(true);
    if (initialMass.available && rtMass.available) {
      expect(rtMass.weightExact).toBeCloseTo(initialMass.weightExact, 6);
    }
    expect(reopened.rawTags['dest']).toBe('true');

    // Edited native infantry: remove field guns -> must NOT resurrect stale constructionSource field guns
    const editedNative = {
      ...nativeUnit,
      motionType: SquadMotionType.MOTORIZED,
      fieldGuns: [],
    };
    const editedDoc = parseBlkOrThrow(exportOrThrow(editedNative));
    expect(editedDoc.motionType).toBe('Motorized');
    expect(editedDoc.rawTags['Field Guns Equipment']).toBeUndefined();

    // Beast-mounted infantry BLK round-trip (real MegaMek Beast:Branth format)
    const beastBlk = `<BlockVersion>\n1\n</BlockVersion>
<Version>\nMAM0\n</Version>
<UnitType>\nInfantry\n</UnitType>
<Name>\nBeast Infantry\n</Name>
<Model>\n(Aerial)\n</Model>
<year>\n3050\n</year>
<type>\nIS Level 3\n</type>
<squad_size>\n7\n</squad_size>
<squadn>\n1\n</squadn>
<motion_type>\nBeast:Branth\n</motion_type>
<Primary>\nElephant Gun\n</Primary>`;
    const beastParsed = handler.parse(parseBlkOrThrow(beastBlk));
    expect(beastParsed.success).toBe(true);
    const beastReopened = parseBlkOrThrow(
      exportOrThrow(beastParsed.data!.unit),
    );
    expect(beastReopened.motionType).toBe('Beast:Branth');

    // Editing a Beast-mounted native infantry to Jump must NOT substitute stale Beast:Branth
    const editedBeastDoc = parseBlkOrThrow(
      exportOrThrow({
        ...beastParsed.data!.unit,
        motionType: SquadMotionType.JUMP,
      }),
    );
    expect(editedBeastDoc.motionType).toBe('Jump');

    // Canonical Beast JSON -> editor mapper -> export -> reopen
    const beastDef = readJson<IUnitContract>(
      'public/data/units/infantry/beast-infantry-aerial.json',
    );
    const beastMapped = mapInfantryDefinition(beastDef);
    const beastState = {
      ...createDefaultInfantryState(beastMapped),
      ...beastMapped,
      isModified: false,
    };
    const beastCatalogDoc = parseBlkOrThrow(exportOrThrow(beastState));
    expect(beastCatalogDoc.motionType).toBe('Beast:Branth');
    expect(beastCatalogDoc.rawTags['Troopers Equipment']).toContain(
      'Free Worlds League Infantry Kit',
    );
  });

  it('round-trips actual ProtoMek BLK through ProtoMechUnitHandler', () => {
    const rawBlk = `<BlockVersion>\n1\n</BlockVersion>
<Version>\nMAM0\n</Version>
<UnitType>\nProtoMek\n</UnitType>
<Name>\nRoc\n</Name>
<Model>\nTest\n</Model>
<year>\n3060\n</year>
<type>\nClan Level 2\n</type>
<Tonnage>\n4\n</Tonnage>
<cruiseMP>\n5\n</cruiseMP>
<jumpingMP>\n5\n</jumpingMP>
<motion_type>\nBiped\n</motion_type>
<armor>\n2\n6\n2\n2\n4\n</armor>
<Torso Equipment>\nCLERSmallLaser\n</Torso Equipment>`;
    const handler = new ProtoMechUnitHandler();
    const nativeUnit = handler.parse(parseBlkOrThrow(rawBlk)).data!.unit;
    const reopened = parseBlkOrThrow(exportOrThrow(nativeUnit));
    expect(reopened.tonnage).toBe(4);
    expect(reopened.equipmentByLocation['Torso']).toEqual(['CLERSmallLaser']);
  });
});

describe('BLK export — explicit refusal of unsupported facts (no silent drops)', () => {
  it('refuses Rotor equipment on a non-VTOL Tank instead of dropping it', () => {
    const tank = createMockVehicleState({
      equipment: [
        {
          id: 'e1',
          equipmentId: 'mast',
          name: 'MastMount',
          location: VTOLLocation.ROTOR,
          isRearMounted: false,
          isTurretMounted: false,
          isSponsonMounted: false,
        },
      ],
    });
    const result = exporter.export(tank);
    expect(result.success).toBe(false);
    expect(result.errors.join(' ')).toMatch(/rotor/i);
  });

  it('refuses second turret on a VTOL instead of dropping it', () => {
    const vtol = createMockVTOLState({
      armorAllocation: {
        ...createMockVTOLState().armorAllocation,
        [VehicleLocation.TURRET_2]: 10,
      },
    });
    const result = exporter.export(vtol);
    expect(result.success).toBe(false);
    expect(result.errors.join(' ')).toMatch(/second turret|turret 2/i);
  });

  it('refuses incomplete patchwork armor on aerospace instead of dropping armorTypeByArc', () => {
    const aero = createMockAerospaceState({
      armorType: ArmorTypeEnum.PATCHWORK,
      armorTypeByArc: { NOSE: 19 },
    });
    const result = exporter.export(aero);
    expect(result.success).toBe(false);
    expect(result.errors.join(' ')).toMatch(/patchwork/i);
  });

  it('refuses unsupported SmallCraft DropShip bay type instead of silently dropping it', () => {
    const sc = createMockAerospaceState({
      unitType: UnitType.SMALL_CRAFT,
      aerospaceSubType: AerospaceSubType.SMALL_CRAFT,
      bays: [{ type: BayType.DROPSHIP, capacity: 1, doors: 1, bayNumber: 1 }],
    });
    const result = exporter.export(sc);
    expect(result.success).toBe(false);
    expect(result.errors.join(' ')).toMatch(/bay|transporter|dropship/i);
  });

  it('refuses Mixed Tech Battle Armor with unknown chassis side instead of guessing Squad/Point', () => {
    const ba = createMockBattleArmorState({
      techBaseMode: TechBaseMode.MIXED,
      chassisTechBase: undefined,
    });
    const result = exporter.export(ba);
    expect(result.success).toBe(false);
    expect(result.errors.join(' ')).toMatch(/mixed.*chassis/i);
  });

  it('refuses Battle Armor equipment assigned to Trooper beyond squadSize', () => {
    const ba = createMockBattleArmorState({
      techBase: TechBase.INNER_SPHERE,
      squadSize: 4,
      equipment: [
        {
          id: 'e1',
          equipmentId: 'sl',
          name: 'Small Laser',
          location: BattleArmorLocation.SQUAD,
          unitLocation: 'Trooper 5',
          isAPMount: false,
          isTurretMounted: false,
          isModular: false,
        },
      ],
    });
    const result = exporter.export(ba);
    expect(result.success).toBe(false);
    expect(result.errors.join(' ')).toMatch(/trooper 5/i);
  });

  it('refuses Beast infantry without a Beast:<spec> mount declaration', () => {
    const inf = createMockInfantryState({
      motionType: SquadMotionType.BEAST,
    });
    const result = exporter.export(inf);
    expect(result.success).toBe(false);
    expect(result.errors.join(' ')).toMatch(/beast/i);
  });

  it('refuses FixedWingSupport with out-of-range BAR rating', () => {
    const fws = createMockAerospaceState({
      unitType: UnitType.CONVENTIONAL_FIGHTER,
      aerospaceSubType: AerospaceSubType.CONVENTIONAL_FIGHTER,
      isFixedWingSupport: true,
      barRating: 1,
    });
    const result = exporter.export(fws);
    expect(result.success).toBe(false);
    expect(result.errors.join(' ')).toMatch(/bar/i);
  });
});
