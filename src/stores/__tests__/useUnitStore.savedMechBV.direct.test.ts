import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { UnitData } from '@/utils/construction/validate-bv-types';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { createUnitStore } from '@/stores/unit/useUnitStore';
import { calculateUnitBV as runtimeBV } from '@/utils/construction/bvAdapter';
import { mechBVTerms } from '@/utils/construction/mechBV/bvTrace';
import { calculateUnitBV } from '@/utils/construction/mechBV/calculator';
import {
  getEditorSaveEra,
  serializeCustomUnitState,
} from '@/utils/serialization/CustomUnitSerializer';
import { serializePortableUnitDocument } from '@/utils/serialization/portableUnitDocument';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

const loader = new UnitLoaderService();

function loadStock(relPath: string): UnitData {
  return JSON.parse(
    readFileSync(
      join(process.cwd(), 'public/data/units/battlemechs', relPath),
      'utf8',
    ),
  ) as UnitData;
}

function saveThroughRealStore(stock: UnitData): {
  saved: UnitData;
  portable: UnitData;
} {
  const mapped = loader.mapToUnitState(parseUnit(stock), true);
  const store = createUnitStore(mapped);
  const state = store.getState();
  const serialized = serializeCustomUnitState(state, {
    id: `saved-${stock.id}`,
    chassis: state.chassis,
    variant: state.model,
    era: getEditorSaveEra(state),
  });
  const saved: UnitData = JSON.parse(JSON.stringify(serialized));
  const { sourceDefinition: _detached, ...portableRest } = serialized;
  const portable: UnitData = JSON.parse(
    serializePortableUnitDocument(portableRest, {
      id: serialized.id,
      family: 'battlemechs',
    }),
  );
  return { saved, portable };
}

const REPRESENTATIVE_UNITS = [
  // Saved ammunition with a shared equipment id, and a torso cockpit.
  '4-clan-invasion/standard/Zeus-X ZEU-X.json',
  '5-civil-war/standard/Great Turtle GTR-2.json',
  // Additional patchwork armor units
  '5-civil-war/standard/Zeus-X ZEU-X2.json',
  '5-civil-war/standard/Victor VTR-9K2 (St. James).json',
  '5-civil-war/standard/Spindrift Aquatic SecurityMech SDT-1.json',
  '6-dark-age/standard/Aquagladius AQS-5 MAM.json',
  // Additional torso-mounted cockpit units
  '4-clan-invasion/standard/Great Turtle GTR-1.json',
  '4-clan-invasion/standard/Epimetheus Prime.json',
  '4-clan-invasion/standard/Hunchback HBK-7X-4.json',
  // Interface cockpit units (no gyro; headSlots crit detection)
  "5-civil-war/standard/'Gestalt' D2X-G.json",
  '6-dark-age/standard/Parash 3.json',
  '6-dark-age/standard/Ryoken III A.json',
  // HarJel II / III units
  '6-dark-age/advanced/Kodiak II Unknown.json',
  '6-dark-age/advanced/Kuma 2.json',
  "6-dark-age/experimental/Agrotera AGT-UA 'Ariel'.json",
  // AES units
  '5-civil-war/advanced/Pack Hunter II Unknown.json',
  '5-civil-war/experimental/Wolfhound WLF-2X.json',
  "5-civil-war/standard/Valiant VAL-NT-JX 'Hot Knife'.json",
  // RISC LPM units
  '6-dark-age/standard/Templar TLR1-ORISC.json',
  "6-dark-age/standard/Tessen TSN-X4R 'Rapunzel'.json",
  // Mixed-tech units
  '3-succession-wars/advanced/Shadow Hawk C.json',
  '3-succession-wars/experimental/Archer C.json',
  '3-succession-wars/experimental/Atlas C.json',
  '3-succession-wars/experimental/Bull Shark BSK-M3.json',
  // Ammo-ID-collision / MGA / MiscType units
  '4-clan-invasion/advanced/Loki C.json',
  '4-clan-invasion/advanced/Loki F.json',
  '6-dark-age/experimental/Butcherbird A.json',
  '6-dark-age/advanced/Carbine CON-9M-JB ConstructionMech MOD.json',
  '5-civil-war/experimental/Revenant UBM-1A.json',
  // Tripod / Turret / Rear / Modular / PPC Cap / LAM / Franken / Blue Shield / Controls
  '6-dark-age/experimental/Ares ARS-V1 Zeus.json',
  '4-clan-invasion/standard/Grand Crusader GRN-D-01-X.json',
  '5-civil-war/experimental/Barghest BGS-4X.json',
  '2-star-league/standard/Atlas AS7-D.json',
  '1-age-of-war/standard/Archer ARC-2R.json',
  '5-civil-war/standard/Banshee BNC-11X.json',
  '4-clan-invasion/standard/Colossus CL-P3.json',
  '2-star-league/experimental/Phoenix Hawk LAM PHX-HK2.json',
  '3-succession-wars/standard/Hybrid Rifleman RFL-3N (Sneede).json',
  "5-civil-war/standard/Spatha SP2-X 'Warlord'.json",
] as const;

// Pinned reference-full.jsonl.gz at mm-data 50f7efef0c9f and MegaMek
// 48fcb2f64. Compare to Java too, so an error shared by stock and saved
// calculations cannot disappear in a round-trip comparison.
// BVCalculator.java:359-420,936-964 and MekBVCalculator.java:71-77.
test.each([
  ['4-clan-invasion/standard/Zeus-X ZEU-X.json', 2119, 767.5, 132],
  ['5-civil-war/standard/Great Turtle GTR-2.json', 2355, 962.5, 0],
] as const)(
  'matches Java before and after saving %s',
  (file, bv, armorBV, ammoBV) => {
    const stock = loadStock(file);
    const { saved, portable } = saveThroughRealStore(stock);
    for (const doc of [stock, saved, portable]) {
      expect(runtimeBV(doc)).toBe(bv);
      const result = calculateUnitBV(doc, doc.id);
      expect(mechBVTerms(result.breakdown!)).toMatchObject({
        armorBV,
        ammoBV,
        weaponBV: 547,
        weaponCount: 4,
      });
    }
  },
);

describe('Direct calculateUnitBV parity on real-store saved and detached portable BattleMechs', () => {
  test.each(REPRESENTATIVE_UNITS)(
    'preserves BV and defensive/offensive breakdown on %s',
    (relPath) => {
      const stock = loadStock(relPath);
      const stockRes = calculateUnitBV(stock, stock.id);
      const { saved, portable } = saveThroughRealStore(stock);
      const savedRes = calculateUnitBV(saved, saved.id);
      const portableRes = calculateUnitBV(portable, portable.id);

      const expected = stockRes.breakdown!;
      for (const [doc, result] of [
        [saved, savedRes],
        [portable, portableRes],
      ] as const) {
        expect(runtimeBV(doc)).toBe(stockRes.bv);
        expect(result.bv).toBe(stockRes.bv);
        for (const key of [
          'armorBV',
          'structureBV',
          'gyroBV',
          'harjelBonus',
          'armoredComponentBV',
          'defensiveBV',
          'weaponCount',
          'weaponBV',
          'ammoBV',
          'offensiveBV',
        ] as const) {
          expect(result.breakdown?.[key]).toBe(expected[key]);
        }
      }

      // Check mechBVTerms weapon location abbreviations stay normalized (no spaces like "LEFT TORSO").
      const savedTerms = mechBVTerms(savedRes.breakdown!);
      const weaponKeys = Object.keys(savedTerms).filter((k) =>
        k.startsWith('weapon.'),
      );
      for (const key of weaponKeys) {
        expect(key.split('.')[2]).not.toMatch(/\s/);
      }
    },
  );
});
