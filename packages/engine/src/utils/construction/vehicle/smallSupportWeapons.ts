import { entryAt } from '@/utils/indexed';

import { hasNativeWeaponBVFlag } from '../equipmentBV/nativeWeaponFlags';
import { getNativeEquipmentLookupToken } from '../equipmentBV/normalization';
import { SOURCE_LOOKUP_ALIASES } from '../equipmentBV/sourceLookupAliases';
import { roundSupportComponentWeight } from './supportRounding';
import { getMountSourceSize } from './variableEquipmentMass';

// InfantrySupportMGLightWeapon.java:64–77 (MegaMek 48fcb2f64). The generic
// native name also matches a battle-armor item. Within a small support
// vehicle, resolve both the BLK spelling and its converted slug as infantry.
// An explicit battle-armor ID must still fail support-vehicle admission.
const INFANTRY_LIGHT_MG = entryAt(SOURCE_LOOKUP_ALIASES, 'machine-gun-light');
export function smallSupportEquipmentId(sourceId: string): string {
  const token = getNativeEquipmentLookupToken(sourceId);
  return token === 'machine gun (light)' || token === 'machine-gun-light'
    ? INFANTRY_LIGHT_MG
    : sourceId;
}

// Tons per clip, by resolved registry identity at MegaMek 48fcb2f64.
const CLIP_TONS = new Map<string, number>([
  ['infantryassaultrifle-registry', 0.00048], // InfantryRifleAutoRifleWeapon.java:80
  ['support-laser-registry', 0.003], // InfantrySupportLaserWeapon.java:77
  [INFANTRY_LIGHT_MG, 0.002], // InfantrySupportMGLightWeapon.java:77
]);

/** TestSupportVehicle.java:858–866,980–988. Round each mount separately.
 * The included first clip adds no mass. Additional clips never increase
 * the weapon tonnage used to size mechanisms or fire controls.
 */
export function smallSupportClipWeight(
  id: string,
  sourceId: string,
  tonnage: number,
): number | undefined {
  const size = getMountSourceSize(sourceId);
  if (!Number.isFinite(size)) return undefined;
  if (size <= 1 || hasNativeWeaponBVFlag(id, 'infantry') === false) return 0;
  const tons = CLIP_TONS.get(id);
  if (tons === undefined) return undefined;
  return roundSupportComponentWeight((size - 1) * tons, tonnage, true);
}
