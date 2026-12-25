import { parseMountSourceSize } from '@/utils/equipment/equipmentSize';
import { entryAt } from '@/utils/indexed';

import { hasNativeWeaponBVFlag } from '../equipmentBV/nativeWeaponFlags';
import { getNativeEquipmentLookupToken } from '../equipmentBV/normalization';
import { SOURCE_LOOKUP_ALIASES } from '../equipmentBV/sourceLookupAliases';
import clipAmmo from './supportClipAmmo.json';
import { roundSupportComponentWeight } from './supportRounding';

// InfantrySupportMGLightWeapon.java:64–77 (MegaMek 48fcb2f64). "Machine Gun
// (Light)" is the infantry gun's internal name; the battle-armor gun only
// displays it (CLBAMGLight.java:56-57). On any vehicle, resolve both the BLK
// spelling and its converted slug as infantry. An explicit battle-armor ID is
// left alone, so it still fails support-vehicle admission.
const INFANTRY_LIGHT_MG = entryAt(SOURCE_LOOKUP_ALIASES, 'machine-gun-light');
export function infantryLightMGEquipmentId(sourceId: string): string {
  const token = getNativeEquipmentLookupToken(sourceId);
  return token === 'machine gun (light)' || token === 'machine-gun-light'
    ? INFANTRY_LIGHT_MG
    : sourceId;
}

// Tons per clip of every infantry weapon in the registry, by resolved identity:
// InfantryWeapon.ammoWeight, inherited where the class named by the entry's
// subType does not set it (weapons/infantry/**.java at MegaMek 48fcb2f64; the
// last assignment in a constructor wins).
const CLIP_TONS: ReadonlyMap<string, number> = new Map(
  Object.entries(clipAmmo),
);

/** TestSupportVehicle.java:858–866,980–988. Round each mount separately.
 * The included first clip adds no mass. Additional clips never increase
 * the weapon tonnage used to size mechanisms or fire controls.
 */
export function smallSupportClipWeight(
  id: string,
  sourceId: string,
  tonnage: number,
): number | undefined {
  const size = parseMountSourceSize(sourceId);
  if (!Number.isFinite(size)) return undefined;
  if (size <= 1 || hasNativeWeaponBVFlag(id, 'infantry') === false) return 0;
  const tons = CLIP_TONS.get(id);
  // An infantry weapon outside the registry has no pinned clip mass.
  if (tons === undefined) return undefined;
  return roundSupportComponentWeight((size - 1) * tons, tonnage, true);
}
