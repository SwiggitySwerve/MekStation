/**
 * Aerospace uniform Reflective / Reactive armor tech-side fidelity across
 * definition mapping -> custom serialization -> reopen, including live
 * construction-weight terms, live & saved-contract BV parity, and absence of
 * invented component tech sides.
 *
 * Pinned upstream authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek`: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 *   - `megamek/src/megamek/common/loaders/BLKFile.java:501-525,1950-1958`
 *     (`loadSVArmor`, `setArmorTechLevelFromDataFile`)
 *   - `megamek/src/megamek/common/equipment/ArmorType.java:96-101,565-664,783-784,822-851,887-917`
 *     (`ArmorType.forEntity` side resolution, Clan Reactive/Reflective)
 *   - `megamek/src/megamek/common/EquipmentType.java:87-88`
 *     (`T_ARMOR_REACTIVE = 2`, `T_ARMOR_REFLECTIVE = 3`)
 *   - `megamek/src/megamek/common/battleValue/BVCalculator.java:1489-1498`
 *     (`armorMultiplier`: `1.5` for both IS and Clan Reactive/Reflective)
 * - `mm-data`: `50f7efef0c9f775b0258f8283525ed4f906e1985`
 */

import fs from 'node:fs';
import path from 'node:path';

import { UnitContract } from '@/types/contracts';
import { Era } from '@/types/temporal/Era';
import { serializeCustomAerospaceState } from '@/utils/serialization/CustomUnitSerializer';

import {
  mapAerospaceDefinitionToState,
  type AerospaceDefinition,
} from '../aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '../definitionTypes';

const AEROSPACE_DATA_DIR = path.join(
  process.cwd(),
  'public/data/units/aerospace',
);

export function loadCatalogAerospaceDefinition(
  fileName: string,
): AerospaceDefinition {
  const raw = JSON.parse(
    fs.readFileSync(path.join(AEROSPACE_DATA_DIR, fileName), 'utf8'),
  );
  const parsed = UnitContract.parse(raw);
  if (!isDefinitionForFamily('aerospace', parsed)) {
    throw new Error(`Expected aerospace definition: ${fileName}`);
  }
  return parsed;
}

export function saveAndReopenAerospace(
  state: ReturnType<typeof mapAerospaceDefinitionToState>,
  id: string,
) {
  const savedRaw = serializeCustomAerospaceState(state, {
    id,
    chassis: state.chassis,
    variant: state.model,
    era: Era.DARK_AGE,
  });
  const saved = UnitContract.parse(JSON.parse(JSON.stringify(savedRaw)));
  if (!isDefinitionForFamily('aerospace', saved)) {
    throw new Error(`Saved unit ${id} is not an aerospace definition`);
  }
  const reopened = mapAerospaceDefinitionToState(saved);
  return { saved, reopened };
}
