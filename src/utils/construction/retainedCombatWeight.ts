import { parseCriticalSlotToken } from '@/services/units/unitLoaderService/equipmentResolution';
import { parsePipeSeparatedCritEntry } from '@/utils/physical/criticalSlotUtils';
import { ceilToHalfTon } from '@/utils/physical/weightUtils';

import type { RetainedEquipmentWeightInput } from './retainedEquipmentWeight';

import { isSuperHeavy } from './constructionRules/tonnage';
import {
  getAmmunitionWeightEntry,
  getEquipmentEntry,
} from './equipmentBVResolver';
import { RetainedMountCounts } from './retainedMountCounts';

// Restrict catalog mass to the systems whose retained cells represent
// installations. Other source tokens can repeat equipment in the live list.
// See retainedCombatWeight.RULES.md for the native definitions.
const COMBAT_SYSTEMS = new Set([
  'antipersonnelpod',
  'blue-shield-particle-field-damper',
  'collapsiblecommandmodule',
  'groundmobilehpg',
  'harjel',
  'harjel-repair-systems-harjel-ii',
  'harjel-repair-systems-harjel-iii',
  'laserinsulator',
  'mass',
  'modulararmor',
  'ppc-capacitor',
  'radical-heat-sink-system',
  'riscemergencycoolantsystem',
  'risclaserpulsemodule',
  'risc-viral-jammer-decoy',
  'vehicularminedispenser',
]);

// MtfFile.java:1044–48,1131–49 and AmmoType.java:2065–68,3601–06,
// 10085,10118,12078–94 (MegaMek 48fcb2f64). The capability suffix and
// cluster variant change the munition, but keep the base bin mass.
function retainedAmmoWeight(token: string, superheavy: boolean): number {
  const bins = parsePipeSeparatedCritEntry(token);
  if (bins.length === 2) {
    if (!superheavy) return 0;
    const [first, second] = bins.map(
      (id) => getAmmunitionWeightEntry(id)?.weight,
    );
    return first !== undefined && second !== undefined ? first + second : 0;
  }
  if (/^Clan Ammo SC Mortar-(1|2|4|8)$/i.test(token)) return 1;
  if (/^CLArrowIVClusterAmmo$/i.test(token))
    return getAmmunitionWeightEntry('CLArrowIVAmmo')?.weight ?? 0;
  if (/^IS Ammo MML-\d+ [LS]RM Artemis-capable$/i.test(token))
    return (
      getAmmunitionWeightEntry(token.replace(/ Artemis-capable$/i, ''))
        ?.weight ?? 0
    );
  return 0;
}

export interface RetainedCombatWeightBreakdown {
  readonly miscEquipment: number;
  readonly ammo: number;
}

/** Count only the retained cells the shared owner found free of live mounts,
 * split into TestEntity misc equipment vs ammunition (MegaMek 48fcb2f64:
 * TestEntity.java:631-668,753-770). */
export function getRetainedCombatWeightBreakdown({
  sourceOnlySlots,
  tonnage,
  equipment,
}: RetainedEquipmentWeightInput): RetainedCombatWeightBreakdown {
  const superheavy = isSuperHeavy(tonnage);
  // A spreadable installation shares one mount across its remaining cells.
  const spread = new Set(
    equipment.map((mount) => mount.equipmentId.toLowerCase()),
  );
  const counts = new RetainedMountCounts(tonnage);
  let miscEquipment = 0;
  let ammo = 0;
  for (const { text, location, kind } of sourceOnlySlots) {
    if (
      kind !== 'unclassified' &&
      kind !== 'electronics' &&
      kind !== 'weapon' &&
      kind !== 'ammunition'
    )
      continue;
    const { lookupToken } = parseCriticalSlotToken(text);
    if (/ammo/i.test(lookupToken)) {
      ammo += retainedAmmoWeight(lookupToken, superheavy);
      continue;
    }
    // MiscType.java:506–07,2223–34.
    if (/^ChainDrape(?:Cape|Apron|Poncho)$/i.test(lookupToken)) {
      const name = lookupToken.toLowerCase();
      if (!spread.has(name)) miscEquipment += ceilToHalfTon(tonnage / 10);
      spread.add(name);
      continue;
    }
    const entry = getEquipmentEntry(lookupToken);
    if (!entry || !COMBAT_SYSTEMS.has(entry.id) || entry.weight === undefined)
      continue;
    // MiscType.java:8238–40,9505–18. Blue Shield spreads across the
    // chassis. The HPG can split a single installation across locations.
    if (entry.id === 'blue-shield-particle-field-damper') {
      if (!spread.has(entry.id)) miscEquipment += entry.weight;
      spread.add(entry.id);
      continue;
    }
    if (!entry.criticalSlots) continue;
    const section = entry.id === 'groundmobilehpg' ? '' : location;
    if (counts.complete(section, entry.id, entry.criticalSlots))
      miscEquipment += entry.weight;
  }
  return { miscEquipment, ammo };
}

/** Count only the retained cells the shared owner found free of live mounts. */
export function getRetainedCombatWeight(
  input: RetainedEquipmentWeightInput,
): number {
  const { miscEquipment, ammo } = getRetainedCombatWeightBreakdown(input);
  return miscEquipment + ammo;
}
