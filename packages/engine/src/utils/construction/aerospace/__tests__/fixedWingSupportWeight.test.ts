import fwsFixtures from '@/services/units/handlers/__tests__/fixtures/fixed-wing-support.json';

import {
  computeFixedWingSupportFuelTonnage,
  computeFixedWingSupportWeight,
} from '../fixedWingSupport';
import { parseBlkOrThrow } from './editorMass.liveFidelity.test-helpers';
import { parseBlkTags } from './fixedWingSupport.test-helpers';

// Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587 & mm-data 50f7efef0c9f775b0258f8283525ed4f906e1985.

/** The checked-in mm-data source file at this path, parsed. */
function nativeDoc(path: string) {
  const row = [...fwsFixtures.rows, ...fwsFixtures.legacyRows].find(
    (candidate) => candidate.path === path,
  );
  if (!row) throw new Error(`No fixed-wing support fixture row: ${path}`);
  return parseBlkOrThrow(row.content);
}

describe('computeFixedWingSupportFuelTonnage (FixedWingSupport.java:157-200)', () => {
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
    const doc = nativeDoc('convfighter/3039u/Boomerang Spotter Plane.blk');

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
    const doc = nativeDoc(
      'convfighter/3075U/Stork Light Refueling Craft (Original).blk',
    );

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
    const doc = nativeDoc('convfighter/TRO VAr/Mosquito Radar Plane IX.blk');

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
    const doc = nativeDoc(
      'vehicles/3085u/Cutting Edge/Zugvogel Omni Support Aircraft A.blk',
    );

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
    const doc = nativeDoc('convfighter/TRO VAr/King Karnov Transport.blk');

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
    const doc = nativeDoc(
      'vehicles/3085u/Cutting Edge/Zugvogel Omni Support Aircraft B.blk',
    );

    const result = computeFixedWingSupportWeight(doc);
    expect(result.available).toBe(true);
    if (!result.available) return;

    expect(result.terms.getWeightCarryingSpace).toBe(54);
    expect(result.terms.getWeightMiscEquip).toBe(23.5);
    expect(result.exact).toBe(200);
    expect(result.rounded).toBe(200);
  });

  it('falls back armor/engine tech ratings to structural_tech_rating and defaults engine_type to Fusion (BLKFixedWingSupportFile.java:96-147)', () => {
    const doc = parseBlkTags({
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
      nativeDoc('vehicles/3145/NTNU/Zugvogel Omni Support Aircraft F.blk'),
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
      nativeDoc('convfighter/XTRs/Primitives III/Vendetta Medium Fighter.blk'),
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
    const zeroArmorIce = {
      UnitType: 'FixedWingSupport',
      year: '3050',
      type: 'IS Level 2',
      SafeThrust: '2',
      engine_type: '1',
      armor: '0\n0\n0\n0',
      barrating: '2',
      structural_tech_rating: '3',
    };
    const weigh = (Name: string, tonnage: string, fuel: string) =>
      computeFixedWingSupportWeight(
        parseBlkTags({ ...zeroArmorIce, Name, tonnage, fuel }),
      );

    const at5 = weigh('Boundary 5t', '5', '10');
    expect(at5.available).toBe(true);
    if (at5.available) {
      // 5t is Medium (not Small): base=0.10 -> 0.5t structure, half-ton rounding
      expect(at5.terms.getWeightStructure).toBe(0.5);
      expect(at5.terms.getFuelTonnage).toBe(0.5);
    }

    const at100 = weigh('Boundary 100t', '100', '100');
    const at100Point5 = weigh('Boundary 100.5t', '100.5', '100');
    expect(at100.available && at100Point5.available).toBe(true);
    if (at100.available && at100Point5.available) {
      expect(at100.terms.getWeightStructure).toBe(10); // 100 * 0.10
      expect(at100Point5.terms.getWeightStructure).toBe(15.5); // ceilHalf(100.5 * 0.15 = 15.075)
    }

    const iceWithEnergyAndC3 = computeFixedWingSupportWeight(
      parseBlkTags({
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
        parseBlkTags({ ...baseValid, UnitType: 'ConvFighter' }),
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
          parseBlkTags({ ...baseValid, [missingTag]: undefined }),
        );
        expect(result.available).toBe(false);
        if (result.available) return;
        expect(result.reason).toMatch(pattern);
      }
    });

    it('reports wrong armor array length and patchwork/unsupported armor types', () => {
      const shortArmor = computeFixedWingSupportWeight(
        parseBlkTags({ ...baseValid, armor: '10\n10\n10' }),
      );
      expect(shortArmor.available).toBe(false);
      if (!shortArmor.available) {
        expect(shortArmor.reason).toMatch(/armor/i);
      }

      const patchwork = computeFixedWingSupportWeight(
        parseBlkTags({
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
        parseBlkTags({ ...baseValid, engine_type: '12' }),
      );
      expect(solar.available).toBe(false);
      if (!solar.available) {
        expect(solar.reason).toMatch(/engine_type/i);
      }

      const unresolved = computeFixedWingSupportWeight(
        parseBlkTags({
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
        parseBlkTags({ ...baseValid, barrating: '6', armor_type: '51' }),
      );
      expect(separateBarMaterial.available).toBe(true);
      if (separateBarMaterial.available) {
        expect(separateBarMaterial.terms.getWeightArmor).toBe(3);
      }

      for (const [label, overrides] of Object.entries({
        outOfRangeBar: { barrating: '11', armor_type: '51' },
        unsupportedArmor: { armor_type: '99' },
        invalidBarTech: {
          barrating: '10',
          armor_type: '51',
          armor_tech_rating: '0',
        },
        slotless: { slotless_equipment: 'ISCASE' },
        badTransport: { transporters: 'cargobay:-5:1:1::-1:0' },
      })) {
        const result = computeFixedWingSupportWeight(
          parseBlkTags({ ...baseValid, ...overrides }),
        );
        expect([label, result.available]).toEqual([label, false]);
      }
    });
  });
});
