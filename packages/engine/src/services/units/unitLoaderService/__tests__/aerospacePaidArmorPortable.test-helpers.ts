/**
 * Portable uniform aerospace paid armor tonnage (`armor.paidTonnage`) write and
 * reopen parity across AeroSpaceFighter, ConventionalFighter, and SmallCraft,
 * plus preservation guards for FixedWingSupport, Patchwork ASF, matching stock
 * payloads, and explicit native SmallCraft `armorWeight`.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` goalPins,
 * commit `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `TestEntity.java:584-586,600-616` (`getWeightArmor` vs `getWeightAllocatedArmor`)
 * - `TestAero.java:1105-1109` (uniform ASF/CF paid vs patchwork allocated)
 * - `TestSmallCraft.java:844` (SmallCraft paid `getWeightArmor()`)
 * - `TestSupportVehicle.java:773-774,1563-1565` (FixedWingSupport installed `getArmorWeight()`)
 * - `BLKFile.java:1371-1373`, `BLKSmallCraftFile.java:200-204`
 * - `BLKAeroSpaceFighterFile.java:212`, `BLKConvFighterFile.java:174`, `BLKFixedWingSupportFile.java:168`
 */

import fs from 'node:fs';
import path from 'node:path';

import { UnitContract } from '@/types/contracts';

import { type AerospaceDefinition } from '../aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '../definitionTypes';

export function loadCatalogAerospace(fileName: string): AerospaceDefinition {
  const raw = JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'public/data/units/aerospace', fileName),
      'utf8',
    ),
  );
  const parsed = UnitContract.parse(raw);
  if (!isDefinitionForFamily('aerospace', parsed)) {
    throw new Error(`Expected aerospace definition for ${fileName}`);
  }
  return parsed;
}

type ArmorWithPaidTonnage = NonNullable<AerospaceDefinition['armor']> & {
  paidTonnage?: number;
  armorWeight?: number;
};

export function withPortableArmorFields(
  def: AerospaceDefinition,
  overrides: {
    readonly byArc?: Record<string, number>;
    readonly paidTonnage?: number;
    readonly armorWeight?: number;
  },
): AerospaceDefinition {
  const { aerospaceEditor: _dropped, ...portable } = def;
  const armor: ArmorWithPaidTonnage = {
    ...(portable.armor as ArmorWithPaidTonnage),
    ...(overrides.byArc ? { byArc: overrides.byArc } : {}),
    ...(overrides.paidTonnage !== undefined
      ? { paidTonnage: overrides.paidTonnage }
      : {}),
    ...(overrides.armorWeight !== undefined
      ? { armorWeight: overrides.armorWeight }
      : {}),
  };
  return {
    ...portable,
    armor,
  } as AerospaceDefinition;
}
