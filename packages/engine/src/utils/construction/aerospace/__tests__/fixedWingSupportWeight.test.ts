import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { BlkParserService } from '@/services/conversion/BlkParserService';

import {
  computeFixedWingSupportFuelTonnage,
  computeFixedWingSupportWeight,
} from '../fixedWingSupport';

// Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587 & mm-data 50f7efef0c9f775b0258f8283525ed4f906e1985.
const parser = new BlkParserService();

function parseBlk(tags: Record<string, string | undefined>): IBlkDocument {
  const lines = Object.entries(tags)
    .filter(([, value]) => value !== undefined)
    .map(([tag, value]) => `<${tag}>\n${value}\n</${tag}>`)
    .join('\n');
  const parsed = parser.parse(lines);
  if (!parsed.success) {
    throw new Error(`BLK parse failed: ${parsed.error.errors.join('; ')}`);
  }
  return parsed.data.document;
}

describe('computeFixedWingSupportFuelTonnage (FixedWingSupport.java:157-200)', () => {
  it('computes small/medium/large kg-per-fuel-point and Prop 0.75 ceil discount', () => {
    // Boomerang Spotter Plane: 4.999t (small), ICE (1), tech D (3), Prop -> ceil(15 * 0.75) = 12 kg/pt
    expect(
      computeFixedWingSupportFuelTonnage({
        tonnage: 4.999,
        fuelPoints: 273,
        engineTechRating: 3,
        engineCode: 1,
        hasPropChassisMod: true,
      }),
    ).toBeCloseTo(3.276, 12);

    // King Karnov KC-9: 200t (large), Fuel Cell (6), tech D (3), Prop -> ceil(28 * 0.75) = 21 kg/pt
    expect(
      computeFixedWingSupportFuelTonnage({
        tonnage: 200,
        fuelPoints: 190,
        engineTechRating: 3,
        engineCode: 6,
        hasPropChassisMod: true,
      }),
    ).toBe(4);

    // Mosquito Radar Plane IX: 75t (medium), Fission (7), tech E (4), no Prop -> 18 kg/pt
    expect(
      computeFixedWingSupportFuelTonnage({
        tonnage: 75,
        fuelPoints: 777,
        engineTechRating: 4,
        engineCode: 7,
        hasPropChassisMod: false,
      }),
    ).toBe(14);
  });

  it('returns 0 tons when Prop chassis mod is paired with Fusion, Fission, or Solar (FixedWingSupport.java:193-197)', () => {
    for (const engineCode of [0, 7, 12]) {
      expect(
        computeFixedWingSupportFuelTonnage({
          tonnage: 80,
          fuelPoints: 250,
          engineTechRating: 3,
          engineCode,
          hasPropChassisMod: true,
        }),
      ).toBe(0);
    }
  });
});

describe('computeFixedWingSupportWeight (TestSupportVehicle / FixedWingSupport)', () => {
  it('computes small kg-standard FWS with Prop, UltraLight, STOL, ejection seat, and cargo (Boomerang Spotter Plane)', () => {
    // mm-data 50f7efef: data/mekfiles/convfighter/3039u/Boomerang Spotter Plane.blk
    const doc = parseBlk({
      UnitType: 'FixedWingSupport',
      Name: 'Boomerang Spotter Plane',
      Model: '',
      year: '2888',
      type: 'IS Level 2',
      motion_type: 'Aerodyne',
      transporters: 'ejectionseats:1.0:0:-1::-1:0\ncargobay:0.013:1:2::-1:0',
      SafeThrust: '4',
      heatsinks: '0',
      fuel: '273',
      engine_type: '1',
      armor_type: '43',
      armor_tech_rating: '3',
      armor_tech_level: '1',
      armor: '0\n0\n0\n0',
      'Nose Equipment': 'ISReconCamera',
      'Body Equipment': 'PropChassisMod\nUltraLightChassisMod\nSTOLChassisMod',
      barrating: '2',
      structural_tech_rating: '3',
      engine_tech_rating: '3',
      tonnage: '4.999',
    });

    const result = computeFixedWingSupportWeight(doc);
    expect(result.available).toBe(true);
    if (!result.available) return;

    expect(result.terms.getWeightStructure).toBeCloseTo(0.36, 12);
    expect(result.terms.getWeightEngine).toBeCloseTo(0.75, 12);
    expect(result.terms.getWeightArmor).toBe(0);
    expect(result.terms.getFuelTonnage).toBeCloseTo(3.276, 12);
    expect(result.terms.getWeightControls).toBeCloseTo(0.1, 12);
    expect(result.terms.getWeightCarryingSpace).toBeCloseTo(0.013, 12);
    expect(result.terms.getWeightWeapon).toBe(0);
    expect(result.terms.getWeightAmmo).toBe(0);
    expect(result.terms.getWeightMiscEquip).toBeCloseTo(0.5, 12);
    expect(result.terms.getWeightHeatSinks).toBe(0);
    expect(result.terms.getWeightPowerAmp).toBe(0);
    expect(result.terms.getWeightMisc).toBe(0);
    expect(result.terms.getArmoredComponentWeight).toBe(0);
    expect(result.exact).toBeCloseTo(4.999, 12);
    expect(result.rounded).toBeCloseTo(4.999, 12);
  });

  it('computes medium FWS with BAR 10 armor, LiquidCargoBay, and Advanced Fire Control (Stork Light Refueling Craft Original)', () => {
    // mm-data 50f7efef: data/mekfiles/convfighter/3075U/Stork Light Refueling Craft (Original).blk
    const doc = parseBlk({
      UnitType: 'FixedWingSupport',
      Name: 'Stork Light Refueling Craft',
      Model: '(Original)',
      year: '2623',
      type: 'IS Level 2',
      motion_type: 'Aerodyne',
      transporters: 'LiquidCargoBay:23.93:1:1::-1:0',
      SafeThrust: '5',
      fuel: '250',
      engine_type: '0',
      armor_type: '51',
      armor_tech_rating: '3',
      armor: '25\n17\n17\n25',
      'Nose Equipment': 'SRM 4',
      'Aft Equipment': 'SRM 4\nRefuelingDrogue',
      'Body Equipment': 'Advanced Fire Control\nArmored Chassis\nIS Ammo SRM-4',
      barrating: '10',
      structural_tech_rating: '3',
      engine_tech_rating: '3',
      tonnage: '80.0',
    });

    const result = computeFixedWingSupportWeight(doc);
    expect(result.available).toBe(true);
    if (!result.available) return;

    expect(result.terms.getWeightStructure).toBe(12);
    expect(result.terms.getWeightEngine).toBe(23);
    expect(result.terms.getWeightArmor).toBe(5.5);
    expect(result.terms.getFuelTonnage).toBe(5);
    expect(result.terms.getWeightControls).toBe(0);
    expect(result.terms.getWeightCarryingSpace).toBeCloseTo(23.93 / 0.91, 12);
    expect(result.terms.getWeightWeapon).toBe(4);
    expect(result.terms.getWeightAmmo).toBe(1);
    expect(result.terms.getWeightMiscEquip).toBe(1.5);
    expect(result.terms.getWeightHeatSinks).toBe(0);
    expect(result.terms.getWeightPowerAmp).toBe(0);
    expect(result.terms.getWeightMisc).toBe(0);
    expect(result.terms.getArmoredComponentWeight).toBe(0);
    expect(result.exact).toBeCloseTo(78.2967032967033, 12);
    expect(result.rounded).toBe(78.5);
  });

  it('computes medium Fission FWS with Basic Fire Control, Comms SIZE, heat sinks, and no power amp (Mosquito Radar Plane IX)', () => {
    // mm-data 50f7efef: data/mekfiles/convfighter/TRO VAr/Mosquito Radar Plane IX.blk
    const doc = parseBlk({
      UnitType: 'FixedWingSupport',
      Name: 'Mosquito Radar Plane',
      Model: 'IX',
      year: '3064',
      type: 'IS Level 3',
      motion_type: 'Aerodyne',
      transporters: 'ejectionseats:6.0:0:-1::-1:0\ncargobay:5.9:1:2::-1:0',
      SafeThrust: '4',
      fuel: '777',
      engine_type: '7',
      armor_type: '47',
      armor_tech_rating: '4',
      armor: '10\n7\n7\n5',
      'Nose Equipment':
        'ISERMediumLaser\nISInfraredImager\nISLookDownRadar\nISHighResImager',
      'Left Wing Equipment':
        'External Stores Hardpoint\nExternal Stores Hardpoint',
      'Right Wing Equipment':
        'External Stores Hardpoint\nExternal Stores Hardpoint',
      'Aft Equipment': 'RemoteSensorDispenser',
      'Body Equipment':
        'STOLChassisMod\nBasic Fire Control\nCommunications Equipment:SIZE:2.0',
      barrating: '6',
      structural_tech_rating: '4',
      engine_tech_rating: '4',
      tonnage: '75.0',
    });

    const result = computeFixedWingSupportWeight(doc);
    expect(result.available).toBe(true);
    if (!result.available) return;

    expect(result.terms.getWeightStructure).toBe(10);
    expect(result.terms.getWeightEngine).toBe(21);
    expect(result.terms.getWeightArmor).toBe(1);
    expect(result.terms.getFuelTonnage).toBe(14);
    expect(result.terms.getWeightControls).toBeCloseTo(0.6, 12);
    expect(result.terms.getWeightCarryingSpace).toBeCloseTo(5.9, 12);
    expect(result.terms.getWeightWeapon).toBe(1);
    expect(result.terms.getWeightAmmo).toBe(0);
    expect(result.terms.getWeightMiscEquip).toBeCloseTo(16.3, 12);
    expect(result.terms.getWeightHeatSinks).toBe(5);
    expect(result.terms.getWeightPowerAmp).toBe(0);
    expect(result.terms.getWeightMisc).toBe(0);
    expect(result.terms.getArmoredComponentWeight).toBe(0);
    expect(result.exact).toBeCloseTo(74.8, 12);
    expect(result.rounded).toBe(75);
  });

  it('computes large Omni FWS classifying ISC3MasterUnit as weapon and honoring baseChassisFireConWeight (Zugvogel A)', () => {
    // mm-data 50f7efef: data/mekfiles/vehicles/3085u/Cutting Edge/Zugvogel Omni Support Aircraft A.blk
    const doc = parseBlk({
      UnitType: 'FixedWingSupport',
      Name: 'Zugvogel Omni Support Aircraft',
      Model: 'A',
      year: '3086',
      type: 'IS Level 3',
      motion_type: 'Aerodyne',
      SafeThrust: '4',
      fuel: '369',
      engine_type: '0',
      armor_type: '51',
      armor_tech_rating: '4',
      omni: '1',
      armor: '51\n51\n51\n51',
      'Nose Equipment': [
        'ISMediumVSPLaser:OMNI',
        'ISHighResImager:OMNI',
        'ISHypersprectralImager:OMNI',
        'ISInfraredImager:OMNI',
        'ISLookDownRadar:OMNI',
      ].join('\n'),
      'Left Wing Equipment': 'ISHighResImager:OMNI',
      'Right Wing Equipment': 'ISHighResImager:OMNI',
      'Aft Equipment': 'ISLBXAC2:OMNI\nISLBXAC2:OMNI\nISHighResImager:OMNI',
      'Body Equipment': [
        'IS LB 2-X AC Ammo:OMNI',
        'IS LB 2-X AC Ammo:OMNI',
        'IS LB 2-X Cluster Ammo:OMNI',
        'ISC3MasterUnit:OMNI',
        'Communications Equipment:OMNI:SIZE:10.0',
        'ISTankCockpitCommandConsole:OMNI',
        'ISCASE',
        'Armored Chassis',
        'STOLChassisMod',
        'OmniChassisMod',
        'Advanced Fire Control',
      ].join('\n'),
      barrating: '10',
      structural_tech_rating: '4',
      engine_tech_rating: '4',
      tonnage: '200.0',
      baseChassisFireConWeight: '5.5',
    });

    const result = computeFixedWingSupportWeight(doc);
    expect(result.available).toBe(true);
    if (!result.available) return;

    expect(result.terms).toEqual({
      getWeightEngine: 45,
      getWeightStructure: 57.5,
      getWeightControls: 0,
      getWeightHeatSinks: 7,
      getWeightArmor: 11.5,
      getWeightMisc: 0,
      getWeightMiscEquip: 46.5,
      getWeightWeapon: 21,
      getWeightAmmo: 3,
      getWeightPowerAmp: 0,
      getWeightCarryingSpace: 0,
      getArmoredComponentWeight: 0,
      getFuelTonnage: 8.5,
    });
    expect(result.exact).toBe(200);
    expect(result.rounded).toBe(200);
  });

  it('computes large Fuel Cell FWS with Prop + VSTOL chassis mods (King Karnov Transport KC-9)', () => {
    // mm-data 50f7efef: data/mekfiles/convfighter/TRO VAr/King Karnov Transport.blk
    const doc = parseBlk({
      UnitType: 'FixedWingSupport',
      Name: 'King Karnov Transport',
      Model: 'KC-9',
      year: '3053',
      type: 'IS Level 2',
      motion_type: 'Aerodyne',
      transporters: 'cargobay:76.0:1:1::-1:0',
      SafeThrust: '3',
      vstol: '1',
      fuel: '190',
      engine_type: '6',
      armor_type: '48',
      armor_tech_rating: '3',
      armor: '34\n33\n33\n33',
      'Body Equipment':
        'Lift Hoist/Arresting Hoist\nPropChassisMod\nVSTOLChassisMod',
      barrating: '7',
      structural_tech_rating: '3',
      engine_tech_rating: '3',
      tonnage: '200.0',
    });

    const result = computeFixedWingSupportWeight(doc);
    expect(result.available).toBe(true);
    if (!result.available) return;

    expect(result.terms).toEqual({
      getWeightEngine: 39,
      getWeightStructure: 72,
      getWeightControls: 0,
      getWeightHeatSinks: 0,
      getWeightArmor: 6,
      getWeightMisc: 0,
      getWeightMiscEquip: 3,
      getWeightWeapon: 0,
      getWeightAmmo: 0,
      getWeightPowerAmp: 0,
      getWeightCarryingSpace: 76,
      getArmoredComponentWeight: 0,
      getFuelTonnage: 4,
    });
    expect(result.exact).toBe(200);
    expect(result.rounded).toBe(200);
  });

  it('computes large Omni FWS with MASH SIZE and lightvehiclebay (Zugvogel B)', () => {
    // mm-data 50f7efef: data/mekfiles/vehicles/3085u/Cutting Edge/Zugvogel Omni Support Aircraft B.blk
    const doc = parseBlk({
      UnitType: 'FixedWingSupport',
      Name: 'Zugvogel Omni Support Aircraft',
      Model: 'B',
      year: '3086',
      type: 'IS Level 2',
      motion_type: 'Aerodyne',
      transporters: 'lightvehiclebay:1.0:1:1::-1:0:omni\ntroopspace:4.0:omni',
      SafeThrust: '4',
      fuel: '369',
      engine_type: '0',
      armor_type: '51',
      armor_tech_rating: '4',
      omni: '1',
      armor: '51\n51\n51\n51',
      'Left Wing Equipment': 'Searchlight:OMNI',
      'Right Wing Equipment': 'Searchlight:OMNI',
      'Body Equipment': [
        'Paramedic Equipment:OMNI',
        'Paramedic Equipment:OMNI',
        'Paramedic Equipment:OMNI',
        'Paramedic Equipment:OMNI',
        'FieldKitchen:OMNI',
        'ISCASE',
        'Armored Chassis',
        'STOLChassisMod',
        'OmniChassisMod',
        'Advanced Fire Control',
        'MASH Equipment:OMNI:SIZE:10.0',
      ].join('\n'),
      barrating: '10',
      structural_tech_rating: '4',
      engine_tech_rating: '4',
      tonnage: '200.0',
      baseChassisFireConWeight: '5.5',
    });

    const result = computeFixedWingSupportWeight(doc);
    expect(result.available).toBe(true);
    if (!result.available) return;

    expect(result.terms.getWeightCarryingSpace).toBe(54);
    expect(result.terms.getWeightMiscEquip).toBe(23.5);
    expect(result.exact).toBe(200);
    expect(result.rounded).toBe(200);
  });

  it('falls back armor/engine tech ratings to structural_tech_rating and defaults engine_type to Fusion (BLKFixedWingSupportFile.java:96-147)', () => {
    const doc = parseBlk({
      UnitType: 'FixedWingSupport',
      Name: 'Defaulted FWS',
      year: '3050',
      type: 'IS Level 2',
      SafeThrust: '4',
      fuel: '100',
      armor: '10\n10\n10\n10',
      barrating: '6',
      structural_tech_rating: '3',
      tonnage: '50.0',
    });

    const result = computeFixedWingSupportWeight(doc);
    expect(result.available).toBe(true);
    if (!result.available) return;

    // 50t medium: structure = 50 * 0.1 * 1.0 = 5; engine = 0.01 * (4+16) * 1.0 * 50 = 10
    // armor = ceilHalf(40 * 0.038 = 1.52) = 2; fuel = ceilHalf(100 * 20 / 1000 = 2) = 2
    expect(result.terms.getWeightStructure).toBe(5);
    expect(result.terms.getWeightEngine).toBe(10);
    expect(result.terms.getWeightArmor).toBe(2);
    expect(result.terms.getFuelTonnage).toBe(2);
    expect(result.exact).toBe(19);
    expect(result.rounded).toBe(19);
  });

  it('computes Mixed-tech Omni FWS with Chemical Lasers (Zugvogel F) and fractional-rounded fighter (Vendetta)', () => {
    // mm-data 50f7efef: data/mekfiles/vehicles/3145/NTNU/Zugvogel Omni Support Aircraft F.blk
    const zugF = computeFixedWingSupportWeight(
      parseBlk({
        UnitType: 'FixedWingSupport',
        Name: 'Zugvogel Omni Support Aircraft',
        Model: 'F',
        year: '3095',
        type: 'Mixed (IS Chassis) Advanced',
        motion_type: 'Aerodyne',
        SafeThrust: '4',
        fuel: '369',
        engine_type: '0',
        armor_type: '51',
        armor_tech_rating: '4',
        omni: '1',
        armor: '51\n51\n51\n51',
        'Nose Equipment': [
          'CLLRM15:OMNI',
          'CLLRM15:OMNI',
          'CLLRM15:OMNI',
          'Thunderbolt 20:OMNI',
          'Thunderbolt 20:OMNI',
        ].join('\n'),
        'Left Wing Equipment': 'CLLRM15:OMNI',
        'Right Wing Equipment': 'CLLRM15:OMNI',
        'Aft Equipment': [
          'CLMediumChemicalLaser:OMNI',
          'CLMediumChemicalLaser:OMNI',
          'CLMediumChemicalLaser:OMNI',
        ].join('\n'),
        'Body Equipment': [
          ...Array<string>(10).fill('Clan Ammo LRM-15:OMNI'),
          ...Array<string>(10).fill('IS Ammo Thunderbolt-20:OMNI'),
          'CLMediumChemLaserAmmo:OMNI',
          'ISCASE',
          'Armored Chassis',
          'STOLChassisMod',
          'OmniChassisMod',
          'Advanced Fire Control',
        ].join('\n'),
        barrating: '10',
        structural_tech_rating: '4',
        engine_tech_rating: '4',
        tonnage: '200.0',
        baseChassisFireConWeight: '5.5',
      }),
    );
    expect(zugF.available).toBe(true);
    if (zugF.available) {
      expect(zugF.terms.getWeightWeapon).toBe(50.5);
      expect(zugF.terms.getWeightAmmo).toBe(21);
      expect(zugF.terms.getWeightHeatSinks).toBe(0);
      expect(zugF.terms.getWeightMiscEquip).toBe(6);
      expect(zugF.exact).toBe(200);
      expect(zugF.rounded).toBe(200);
    }

    // mm-data 50f7efef: data/mekfiles/convfighter/XTRs/Primitives III/Vendetta Medium Fighter.blk
    const vendetta = computeFixedWingSupportWeight(
      parseBlk({
        UnitType: 'FixedWingSupport',
        Name: 'Vendetta Medium Fighter',
        year: '2328',
        type: 'IS Level 4',
        motion_type: 'Aerodyne',
        transporters: 'standardseats:3.0:0:-1::-1:0',
        SafeThrust: '5',
        fuel: '250',
        engine_type: '0',
        armor_type: '51',
        armor_tech_rating: '3',
        armor: '15\n15\n15\n10',
        'Nose Equipment': 'Large Laser\nSmall Laser',
        'Left Wing Equipment': 'Medium Laser',
        'Right Wing Equipment': 'Medium Laser',
        'Body Equipment': [
          'Armored Chassis',
          'Advanced Fire Control',
          ...Array<string>(6).fill('External Stores Hardpoint'),
        ].join('\n'),
        barrating: '10',
        structural_tech_rating: '3',
        engine_tech_rating: '3',
        tonnage: '60.0',
      }),
    );
    expect(vendetta.available).toBe(true);
    if (vendetta.available) {
      expect(vendetta.terms.getWeightControls).toBeCloseTo(0.225, 12);
      expect(vendetta.terms.getWeightHeatSinks).toBe(15);
      expect(vendetta.terms.getWeightMiscEquip).toBeCloseTo(2.2, 12);
      expect(vendetta.exact).toBeCloseTo(59.925, 12);
      expect(vendetta.rounded).toBe(60);
    }
  });

  it('applies exact size-class boundaries (5t medium, 100t medium, 100.5t large), ICE power amps, and C3 Master fire-control basis', () => {
    const at5 = computeFixedWingSupportWeight(
      parseBlk({
        UnitType: 'FixedWingSupport',
        Name: 'Boundary 5t',
        year: '3050',
        type: 'IS Level 2',
        SafeThrust: '2',
        fuel: '10',
        engine_type: '1',
        armor: '0\n0\n0\n0',
        barrating: '2',
        structural_tech_rating: '3',
        tonnage: '5',
      }),
    );
    expect(at5.available).toBe(true);
    if (at5.available) {
      // 5t is Medium (not Small): base=0.10 -> 0.5t structure, half-ton rounding
      expect(at5.terms.getWeightStructure).toBe(0.5);
      expect(at5.terms.getFuelTonnage).toBe(0.5);
    }

    const at100 = computeFixedWingSupportWeight(
      parseBlk({
        UnitType: 'FixedWingSupport',
        Name: 'Boundary 100t',
        year: '3050',
        type: 'IS Level 2',
        SafeThrust: '2',
        fuel: '100',
        engine_type: '1',
        armor: '0\n0\n0\n0',
        barrating: '2',
        structural_tech_rating: '3',
        tonnage: '100',
      }),
    );
    const at100Point5 = computeFixedWingSupportWeight(
      parseBlk({
        UnitType: 'FixedWingSupport',
        Name: 'Boundary 100.5t',
        year: '3050',
        type: 'IS Level 2',
        SafeThrust: '2',
        fuel: '100',
        engine_type: '1',
        armor: '0\n0\n0\n0',
        barrating: '2',
        structural_tech_rating: '3',
        tonnage: '100.5',
      }),
    );
    expect(at100.available && at100Point5.available).toBe(true);
    if (at100.available && at100Point5.available) {
      expect(at100.terms.getWeightStructure).toBe(10); // 100 * 0.10
      expect(at100Point5.terms.getWeightStructure).toBe(15.5); // ceilHalf(100.5 * 0.15 = 15.075)
    }

    const iceWithEnergyAndC3 = computeFixedWingSupportWeight(
      parseBlk({
        UnitType: 'FixedWingSupport',
        Name: 'ICE Laser C3 FWS',
        year: '3060',
        type: 'IS Level 2',
        SafeThrust: '3',
        fuel: '100',
        engine_type: '1',
        armor: '0\n0\n0\n0',
        'Nose Equipment': 'Medium Laser',
        'Body Equipment': 'ISC3MasterUnit\nAdvanced Fire Control',
        barrating: '6',
        structural_tech_rating: '3',
        tonnage: '50',
      }),
    );
    expect(iceWithEnergyAndC3.available).toBe(true);
    if (iceWithEnergyAndC3.available) {
      expect(iceWithEnergyAndC3.terms.getWeightWeapon).toBe(6); // 1t ML + 5t C3M
      expect(iceWithEnergyAndC3.terms.getWeightPowerAmp).toBe(0.5); // ceilHalf(1 / 10)
      expect(iceWithEnergyAndC3.terms.getWeightMiscEquip).toBe(1); // ceilHalf(6 / 10)
    }
  });

  describe('unavailable diagnostics for missing or unsupported facts', () => {
    const baseValid = {
      UnitType: 'FixedWingSupport',
      Name: 'Base FWS',
      year: '3050',
      type: 'IS Level 2',
      SafeThrust: '4',
      fuel: '100',
      engine_type: '0',
      armor_type: '47',
      armor: '10\n10\n10\n10',
      barrating: '6',
      structural_tech_rating: '3',
      tonnage: '50.0',
    };

    it('rejects non-FixedWingSupport unit types', () => {
      const result = computeFixedWingSupportWeight(
        parseBlk({ ...baseValid, UnitType: 'ConvFighter' }),
      );
      expect(result.available).toBe(false);
      if (result.available) return;
      expect(result.reason).toMatch(/FixedWingSupport/i);
    });

    it('reports missing SafeThrust, fuel, or structural_tech_rating', () => {
      for (const [missingTag, pattern] of [
        ['SafeThrust', /SafeThrust/i],
        ['fuel', /fuel/i],
        ['structural_tech_rating', /structural_tech_rating/i],
      ] as const) {
        const result = computeFixedWingSupportWeight(
          parseBlk({ ...baseValid, [missingTag]: undefined }),
        );
        expect(result.available).toBe(false);
        if (result.available) return;
        expect(result.reason).toMatch(pattern);
      }
    });

    it('reports wrong armor array length and patchwork/unsupported armor types', () => {
      const shortArmor = computeFixedWingSupportWeight(
        parseBlk({ ...baseValid, armor: '10\n10\n10' }),
      );
      expect(shortArmor.available).toBe(false);
      if (!shortArmor.available) {
        expect(shortArmor.reason).toMatch(/armor/i);
      }

      const patchwork = computeFixedWingSupportWeight(
        parseBlk({
          ...baseValid,
          armor_type: '7',
          barrating: undefined,
        }),
      );
      expect(patchwork.available).toBe(false);
      if (!patchwork.available) {
        expect(patchwork.reason).toMatch(/patchwork/i);
      }
    });

    it('reports unsupported engine_type (Solar) and unresolved equipment with diagnostics', () => {
      const solar = computeFixedWingSupportWeight(
        parseBlk({ ...baseValid, engine_type: '12' }),
      );
      expect(solar.available).toBe(false);
      if (!solar.available) {
        expect(solar.reason).toMatch(/engine_type/i);
      }

      const unresolved = computeFixedWingSupportWeight(
        parseBlk({
          ...baseValid,
          'Body Equipment': 'NonexistentFluxCapacitor',
        }),
      );
      expect(unresolved.available).toBe(false);
      if (!unresolved.available) {
        expect(unresolved.unresolved).toContain('NonexistentFluxCapacitor');
        expect(unresolved.terms?.getWeightStructure).toBe(5);
        expect(unresolved.terms?.getWeightEngine).toBe(10);
      }

      // BLKFile.java:501-513, Entity.java:13153-13156: installed material (51 = BAR 10)
      // is weighed independently of protection barrating (6): 40 * 0.063 = 2.52 -> 3.0 t.
      const separateBarMaterial = computeFixedWingSupportWeight(
        parseBlk({ ...baseValid, barrating: '6', armor_type: '51' }),
      );
      expect(separateBarMaterial.available).toBe(true);
      if (separateBarMaterial.available) {
        expect(separateBarMaterial.terms.getWeightArmor).toBe(3);
      }

      const outOfRangeBar = computeFixedWingSupportWeight(
        parseBlk({ ...baseValid, barrating: '11', armor_type: '51' }),
      );
      expect(outOfRangeBar.available).toBe(false);

      const unsupportedArmor = computeFixedWingSupportWeight(
        parseBlk({ ...baseValid, armor_type: '99' }),
      );
      expect(unsupportedArmor.available).toBe(false);

      const invalidBarTech = computeFixedWingSupportWeight(
        parseBlk({
          ...baseValid,
          barrating: '10',
          armor_type: '51',
          armor_tech_rating: '0',
        }),
      );
      expect(invalidBarTech.available).toBe(false);

      const slotless = computeFixedWingSupportWeight(
        parseBlk({ ...baseValid, slotless_equipment: 'ISCASE' }),
      );
      expect(slotless.available).toBe(false);

      const badTransport = computeFixedWingSupportWeight(
        parseBlk({ ...baseValid, transporters: 'cargobay:-5:1:1::-1:0' }),
      );
      expect(badTransport.available).toBe(false);
    });
  });
});
