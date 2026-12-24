import type { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import { parseCriticalSlotToken } from '@/services/units/unitLoaderService/equipmentResolution';
import { configurationRegistry } from '@/types/construction/mechConfigRegistry';
import { itemAt } from '@/utils/indexed';
import { ceilToHalfTon } from '@/utils/physical/weightUtils';

import type { RetainedEquipmentWeightInput } from './retainedEquipmentWeight';

import { getEquipmentEntry } from './equipmentBVResolver';
import { RetainedMountCounts } from './retainedMountCounts';
import {
  applyVehicleDumperWeights,
  type IVehicleDumperMount,
  isVehicleDumperId,
  resolveVehicleVariableMass,
} from './vehicle/variableEquipmentMass';

// Share the catalog's mass and slot counts for fixed equipment. Native MTF
// names for the sprayer and ejection seat differ from the registry spelling.
const FIXED = new Map([
  ['lift hoist/arresting hoist', 'lift-hoist-arresting-hoist'],
  ['lift hoist', 'lift-hoist'],
  ['salvage arm', 'salvage-arm'],
  ['mechsprayer', 'sprayer-mech'],
  ['ejection seat (industrial mech)', 'ejection-seat-industrialmech'],
  ['mediumbridgelayer', 'bridge-layer-medium'],
  ['fluid suction system (light - mech)', 'fluid-suction-system-light-mech'],
  ['paramedic equipment', 'paramedic-equipment'],
  ['cargo container (10 tons)', 'cargo-container-10-tons'],
]);
const SIZED = new Map([
  ['cargo', 'cargo'],
  ['liquid storage', 'liquid-storage'],
  ['communications equipment', 'communications-equipment'],
]);

export interface RetainedIndustrialWeightBreakdown {
  readonly miscEquipment: number;
  readonly ammo: number;
}

/** Only unrepresented source cells reach this calculation, split into
 * TestEntity misc equipment vs ammunition (MegaMek 48fcb2f64:
 * AmmoType.java:169,173,2986,3350,6138-6143; MiscType.java). */
export function getRetainedIndustrialWeightBreakdown(
  input: RetainedEquipmentWeightInput,
): RetainedIndustrialWeightBreakdown {
  const { sourceOnlySlots, tonnage, configuration, engineWeight } = input;
  if (sourceOnlySlots.length === 0) return { miscEquipment: 0, ammo: 0 };
  const context = { tonnage, engineWeight, isSupportVehicle: false };
  const cargo: IVehicleDumperMount<MechLocation>[] = [];
  const grouped = new RetainedMountCounts(tonnage);
  const enhancedLimbs = new Set<MechLocation>();
  const spread = new Set<string>();
  let miscEquipment = 0;
  let ammo = 0;

  // A live mount can replace just one of the original cells. Its payload
  // covers the whole installation, except for zero-mass catalog placeholders.
  for (const mount of input.equipment) {
    if (mount.weight <= 0) continue;
    const id = mount.equipmentId.toLowerCase();
    if (
      id === 'environmental-sealing-mech' ||
      id === 'environmental sealing (mech)'
    )
      spread.add('environmental sealing (mech)');
    if (/^ram[ -]?plate$/.test(id)) spread.add('ram plate');
    if (mount.location && /^(?:is|cl)?aes$/.test(id))
      enhancedLimbs.add(mount.location);
  }

  for (const { text, location } of sourceOnlySlots) {
    // "(Rear)" is part of the dumper's name, not a firing arc suffix.
    if (/^dumper \(/i.test(text)) {
      const id = getEquipmentEntry(text)?.id;
      if (id && isVehicleDumperId(id))
        cargo.push({ id, location, sourceId: text, weight: null });
      continue;
    }
    const parsed = parseCriticalSlotToken(text);
    const { size } = parsed.parameters;
    // In MTF the pod marker can precede the size, and armor follows it.
    const name = (
      size
        ? parseCriticalSlotToken(itemAt(parsed.lookupToken.split(/:size:/i), 0))
            .lookupToken
        : parsed.lookupToken
    ).toLowerCase();

    // MiscType.java:839–840,1299–1307 (48fcb2f64). Each variable hold
    // occupies ceil(size) cells, including the last fractional ton.
    if (size) {
      const id = SIZED.get(name);
      if (!id || size.value === undefined || size.value <= 0) continue;
      const sourceId = name + ':SIZE:' + size.value;
      if (!grouped.complete(location, sourceId, Math.ceil(size.value)))
        continue;
      miscEquipment +=
        resolveVehicleVariableMass({ id }, sourceId, context) ?? 0;
      if (id === 'cargo') cargo.push({ id, location, sourceId, weight: 0 });
      continue;
    }
    const fixedId = FIXED.get(name);
    if (fixedId) {
      const item = getEquipmentEntry(fixedId);
      // The 10 t container has a fixed mass but uses the default mount size
      // of one to allocate its cells (Mounted.java:138, MiscType.java:1301-1305).
      const slots =
        fixedId === 'cargo-container-10-tons' ? 1 : item?.criticalSlots;
      if (slots && grouped.complete(location, fixedId, slots))
        miscEquipment += item?.weight ?? 0;
      continue;
    }
    switch (name) {
      case 'environmental sealing (mech)':
      case 'ram plate':
        // Both are spreadable. One unit-wide installation spans locations.
        if (!spread.has(name)) {
          spread.add(name);
          miscEquipment +=
            name === 'ram plate'
              ? Math.ceil(tonnage / 10)
              : ceilToHalfTon(tonnage / 10);
        }
        break;
      case 'isaes':
      case 'claes':
        // MiscType.java:690–695. AES is installed once per enhanced limb.
        if (!enhancedLimbs.has(location)) {
          enhancedLimbs.add(location);
          miscEquipment += ceilToHalfTon(
            tonnage /
              (configurationRegistry.isQuadConfiguration(configuration)
                ? 50
                : 35),
          );
        }
        break;
      case 'extended fuel tank': {
        const tank = ceilToHalfTon(engineWeight / 10);
        if (tank > 0 && grouped.complete(location, name, Math.ceil(tank)))
          miscEquipment += tank;
        break;
      }
      case 'isdroneoperatingsystem':
      case 'isboobytrap':
        miscEquipment +=
          resolveVehicleVariableMass({ id: name.slice(2) }, name, context) ?? 0;
        break;
      case 'isfluidgun ammo':
      case 'clfluidgun ammo':
      case 'is ammo nail/rivet - full':
      case 'cl ammo nail/rivet - full':
        ammo += 1;
        break;
      case 'lam fuel tank':
        miscEquipment += 1;
        break;
    }
  }
  applyVehicleDumperWeights(cargo, context);
  return {
    miscEquipment:
      miscEquipment +
      cargo.reduce((sum, mount) => sum + (mount.weight ?? 0), 0),
    ammo,
  };
}

/** Only unrepresented source cells reach this calculation. Each physical
 * installation contributes once. See retainedIndustrialWeight.RULES.md. */
export function getRetainedIndustrialWeight(
  input: RetainedEquipmentWeightInput,
): number {
  const { miscEquipment, ammo } = getRetainedIndustrialWeightBreakdown(input);
  return miscEquipment + ammo;
}
