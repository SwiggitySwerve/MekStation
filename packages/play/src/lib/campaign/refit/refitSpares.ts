/**
 * The day processor reads the spares recorded on the order. Only planning
 * a refit needs to serialize editor designs (refitTakenOff.ts).
 */
import type { IPartsInventoryItem } from '@/types/campaign/PartsInventory';
import type { PartQuality } from '@/types/campaign/quality/PartQuality';
import type { IRefitOrder, IRefitSpare } from '@/types/campaign/Refit';
import type {
  IDestroyedComponent,
  IUnitCombatState,
  IUnitMaxState,
} from '@/types/campaign/UnitCombatState';

import { partIdFor } from '../partIdentity';
import { damagedPartsAfterRefit } from './refitDamagedParts';

/** `Left Arm` as damage and donor frames name it. */
export const placeKey = (place: string): string =>
  place.toLowerCase().replace(/[ -]/g, '_');

interface IWornUnit {
  readonly state: IUnitCombatState | undefined;
  readonly limits: IUnitMaxState | undefined;
}

/** The damaged parts the new design no longer has. */
function damageTakenOff(
  { targetDesign }: Pick<IRefitOrder, 'targetDesign'>,
  { state }: IWornUnit,
): IDestroyedComponent[] {
  const damaged = state?.destroyedComponents ?? [];
  if (!targetDesign?.parts) return [...damaged];
  const key = ({ location, slot, name }: IDestroyedComponent) =>
    [location, slot, name].join('|');
  const kept = damagedPartsAfterRefit(damaged, targetDesign.parts).map(key);
  return damaged.filter((one) => {
    const index = kept.indexOf(key(one));
    if (index < 0) return true;
    kept.splice(index, 1);
    return false;
  });
}

/**
 * Whether this damage is the item's own. A slot text does not always lead to the
 * item's id (`ISTargeting Computer`), so its slot counts as well as its name. An
 * older battle names the part without its place.
 */
function isDamageOf(
  { partId, partName, location, slots = [] }: IRefitSpare,
  damage: IDestroyedComponent,
): boolean {
  const placed = damage.location !== 'unknown';
  if (placed && placeKey(damage.location) !== placeKey(location ?? ''))
    return false;
  const at = damage.hits?.map(({ slotIndex }) => slotIndex) ?? [damage.slot];
  return (
    (placed && at.some((slot) => slots.includes(slot))) ||
    [partId, partIdFor(partName)].includes(partIdFor(damage.name))
  );
}

/**
 * Whether what the unit records says this part is whole. `gone` is the damage
 * that came off with the items; one entry explains one item.
 */
function isWhole(
  spare: IRefitSpare,
  { state, limits }: IWornUnit,
  gone: IDestroyedComponent[],
): boolean {
  const { system, location, structure } = spare;
  if (!state || !system || !location) return true;
  const place = placeKey(location);
  const held = state.currentStructurePerLocation?.[place];
  const blownOff =
    held === 0 ||
    (state.destroyedLocations ?? []).some((one) => placeKey(one) === place);
  if (system === 'item') {
    const hit = gone.findIndex((one) => isDamageOf(spare, one));
    if (hit >= 0) gone.splice(hit, 1);
    return hit < 0 && !blownOff;
  }
  const broken = (state.destroyedComponents ?? []).filter(
    (one) => system !== 'frame' || placeKey(one.location) === place,
  );
  const named = (pattern: RegExp) =>
    broken.some(
      ({ name, componentType }) =>
        pattern.test(name) || pattern.test(componentType),
    );
  if (system === 'engine') return !named(/engine/i);
  if (system === 'gyro') return !named(/gyro/i);
  if (system === 'cockpit') return !named(/cockpit/i);
  const full = limits?.maxStructurePerLocation[place] ?? structure ?? 0;
  return (
    !blownOff && (held === undefined || held >= full) && !named(/hip|shoulder/i)
  );
}

/**
 * The lots a finished refit adds to stores, one for each kind of part. The lot
 * is named by the order, so a day saved again adds nothing. An older order
 * lists fewer parts or none.
 */
export function sparesForStores(
  order: Pick<IRefitOrder, 'id' | 'toStores' | 'targetDesign'>,
  unit: IWornUnit & { readonly quality: PartQuality; readonly date: Date },
): readonly IPartsInventoryItem[] {
  const gone = damageTakenOff(order, unit);
  const lots = new Map<string, IPartsInventoryItem>();
  for (const spare of order.toStores ?? []) {
    if (!isWhole(spare, unit, gone)) continue;
    const { partId, partName, quantity, system, unitTonnage } = spare;
    lots.set(partId, {
      inventoryId: `${order.id}-${partId}`,
      partId,
      partName,
      quantity: quantity + (lots.get(partId)?.quantity ?? 0),
      source: 'refit',
      acquiredAt: unit.date.toISOString(),
      // Only what was on the unit is worn as it is.
      ...(system && { quality: unit.quality }),
      ...(unitTonnage !== undefined && { unitTonnage }),
    });
  }
  return Array.from(lots.values());
}
