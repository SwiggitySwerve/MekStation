/**
 * Pre-Phase-2 Battle Armor Editor Snapshot Reopen — Stale `weightPerTrooper` Healing
 *
 * Verifies that reopening saved Battle Armor contracts carrying pre-Phase-2
 * `smallUnitEditor.weightPerTrooper` values (class budget caps such as 750/1000/1500
 * or stale pre-Phase-2 defaults) re-derives actual per-suit mass from current edited
 * inputs through the single owner `deriveBattleArmorSuitMassFromState`, while
 * preserving valid construction hand edits, explicit zeros, unavailable results (`NaN`,
 * never falling back to a stale class cap), and metadata.
 *
 * Independent of `docs/data/examples/*.json`: constructs representative pre-Phase-2
 * snapshots directly from canonical catalog units and custom drafts.
 *
 * Pinned authority (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `megamek/src/megamek/common/verifier/TestBattleArmor.java:465-505,1293-1314`
 *   - `megamek/src/megamek/common/battleArmor/BattleArmor.java:1200-1202`
 *   - `megamek/src/megamek/common/loaders/BLKBattleArmorFile.java:69-79,145-156`
 *   - `megamek/src/megamek/common/loaders/BLKFile.java:1950-1989`
 */

import fs from 'node:fs';
import path from 'node:path';

import { UnitContract, type IUnitContract } from '@/types/contracts';

const BA_DIR = 'public/data/units/battlearmor';

export function loadCatalogBA(filename: string): IUnitContract {
  return UnitContract.parse(
    JSON.parse(fs.readFileSync(path.join(BA_DIR, filename), 'utf8')),
  );
}
