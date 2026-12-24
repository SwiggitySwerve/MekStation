/**
 * Targeted Battle Armor Portable Contract Round-Trip, Edit-Fidelity, and
 * Negative-Rejection Tests.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` goalPins):
 * - `megamek@48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `BattleArmor.java:112-120,1820-1828` (manipulator internal names & arm lookup)
 *   - `BLKBattleArmorFile.java:69-79,146-156,213-255` (exoskeleton, HarJel, turret, mount qualifiers)
 *   - `BLKFile.java:1499-1535,1950-1989` (equipment line encoding & armor tech level)
 *   - `ArmorType.java:1422-1834` (IS/Clan per-point armor weight & TechBase.ALL normalization)
 *   - `TestBattleArmor.java:435-525,1170-1314` (per-trooper mass & squad totals)
 */

import fs from 'node:fs';
import path from 'node:path';

import { UnitContract, type IUnitContract } from '@/types/contracts';
import { deriveBattleArmorSourceMass } from '@/utils/construction/battlearmor/sourceMassAdapter';
import { projectBattleArmorStateToBlkSource } from '@/utils/construction/battlearmor/suitMassProjection';
import { getEditorSaveEra } from '@/utils/serialization/CustomUnitSerializer';

import type { mapBattleArmorDefinitionToState } from '../smallUnitDefinitionMapper';

const BA_DIR = 'public/data/units/battlearmor';

export function readCatalogBA(filename: string): IUnitContract {
  return UnitContract.parse(
    JSON.parse(fs.readFileSync(path.join(BA_DIR, filename), 'utf8')),
  );
}

export function saveIdentity(
  state: ReturnType<typeof mapBattleArmorDefinitionToState>,
  id = 'custom-ba-portable',
) {
  return {
    id,
    chassis: state.chassis,
    variant: state.model,
    era: getEditorSaveEra(state),
  };
}

export function stripEditorWrappers(saved: IUnitContract): IUnitContract {
  const clone = JSON.parse(JSON.stringify(saved)) as Record<string, unknown>;
  for (const wrapper of [
    'smallUnitEditor',
    'sourceDefinition',
    'librarySource',
  ]) {
    delete clone[wrapper];
  }
  return UnitContract.parse(clone);
}

export function measureState(
  state: ReturnType<typeof mapBattleArmorDefinitionToState>,
) {
  const projected = projectBattleArmorStateToBlkSource(state);
  if (!projected.ok) {
    return { ok: false as const, reason: projected.reason };
  }
  const facts = deriveBattleArmorSourceMass(projected.source);
  if (!Number.isFinite(facts.weightTotal)) {
    return {
      ok: false as const,
      reason: facts.unavailable ?? JSON.stringify(facts.termGaps),
    };
  }
  return {
    ok: true as const,
    quantities: facts.quantities,
    terms: facts.terms,
    maxKg: Math.max(...facts.troopers.map((t) => Math.round(t.total * 1000))),
    storedKg: state.weightPerTrooper,
    armorTech: projected.source.armorTech,
    rawTags: projected.source.rawTags,
  };
}
