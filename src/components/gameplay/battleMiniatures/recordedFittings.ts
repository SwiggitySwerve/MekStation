/**
 * Only the local session can supply exterior equipment beyond weapon rows.
 * @spec openspec/changes/render-battle-miniatures/specs/tactical-map-interface/spec.md
 */
import type { IGameUnit } from '@/types/gameplay';
import type { ICriticalSlotEntry } from '@/utils/gameplay/criticalHitResolution';

import { mapMechLocation } from '@/services/units/unitLoaderService/componentMappers';
import { parseCriticalSlotToken } from '@/services/units/unitLoaderService/criticalSlotToken';
import {
  LOCATION_SLOT_COUNTS,
  type MechLocation,
} from '@/types/construction/CriticalSlotAllocation';
import { CATALOG_TO_RUNNER_LOC } from '@/types/gameplay/CatalogCombatLocations';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import { normalizeWeaponKey } from '@/utils/effects/weaponEffectMap';
import { isTagDesignatorWeapon } from '@/utils/gameplay/designatorMarkers';
import { QUAD_LOCATIONS } from '@/utils/mech/mechLocationRegistry';

import type { IMiniatureMount } from '../miniatureWorkshop/loadout/types';
import type { IBodyRequest } from './requests';

import { describeMountStyle } from '../miniatureWorkshop/loadout/mountStyle';

export interface IRecordedFitting {
  readonly location: MechLocation;
  readonly slotIndex: number;
  readonly name: string;
}

function exteriorKind(name: string) {
  const { style, basis } = describeMountStyle({
    equipmentId: name,
    name,
    instanceId: '',
  });
  if (style.internal || (basis !== 'id' && basis !== 'name')) return;
  switch (style.family) {
    case 'melee':
    case 'shield':
    case 'sensor':
    case 'jump':
      return style.family;
  }
  return undefined;
}

function exteriorName(cell: ICriticalSlotEntry): string | undefined {
  if (
    !['equipment', 'jump_jet', 'weapon'].includes(cell.componentType) ||
    cell.linkedCriticalWeaponId !== undefined ||
    cell.linkedCriticalWeaponName !== undefined ||
    cell.hotLoaded !== undefined ||
    cell.ammoBinId !== undefined ||
    cell.explosionDamage !== undefined ||
    cell.explosionRequiresSecondaryEffects !== undefined ||
    typeof cell.componentName !== 'string'
  )
    return;
  const token = parseCriticalSlotToken(cell.componentName);
  if (token.isRearMounted || token.isTurretMounted) return;
  const kind = exteriorKind(token.lookupToken);
  if (kind && (kind === 'jump') === (cell.componentType === 'jump_jet'))
    return token.lookupToken;
  return undefined;
}

/** Fail closed on an incomplete or ambiguous binding. A single weapon may
 * occupy several cells. Every cell must agree with its disclosed location. */
export function recordedFittings(
  manifest: IGameUnit['criticalSlotManifest'],
  rows: IBodyRequest['weapons'],
): readonly IRecordedFitting[] | undefined {
  if (!manifest || !rows?.length) return;
  const allowed = new Map<string, MechLocation>();
  // A TAG or C3 master is fired like a weapon, but a figure shows it as a fitting.
  const designators = new Set<string>();
  for (const { id, name, location } of rows) {
    const where = typeof location === 'string' && mapMechLocation(location);
    if (!where || !id || allowed.has(id)) return;
    allowed.set(id, where);
    if (isTagDesignatorWeapon({ id, name })) designators.add(id);
  }
  const bound = new Set<string>();
  const places = new Set<MechLocation>();
  const fittings: IRecordedFitting[] = [];
  for (const [section, cells] of Object.entries(manifest)) {
    const location = mapMechLocation(section);
    if (!location || places.has(location) || !Array.isArray(cells)) return;
    places.add(location);
    const seen = new Set<number>();
    for (const cell of cells) {
      if (!cell) return;
      const { slotIndex, weaponId, componentType } = cell;
      if (
        !Number.isInteger(slotIndex) ||
        slotIndex < 0 ||
        slotIndex >= LOCATION_SLOT_COUNTS[location] ||
        seen.has(slotIndex)
      )
        return;
      seen.add(slotIndex);
      if (componentType === 'weapon' || weaponId !== undefined) {
        if (
          componentType !== 'weapon' ||
          !weaponId ||
          allowed.get(weaponId) !== location
        )
          return;
        bound.add(weaponId);
        if (!designators.has(weaponId)) continue;
      }
      const name = exteriorName(cell);
      if (name) fittings.push({ location, slotIndex, name });
    }
  }
  if (bound.size !== allowed.size || !fittings.length) return;
  return fittings;
}

// Session manifests use combat locations for quad legs. Invert the shared
// catalog mapping only after the actual frame layout has resolved.
const quadSections = new Map(
  QUAD_LOCATIONS.map((location) => [
    CATALOG_TO_RUNNER_LOC[location.toUpperCase().replaceAll(' ', '_')],
    location,
  ]),
);
function onFrame(location: MechLocation, configuration: MechConfiguration) {
  if (
    configuration !== MechConfiguration.QUAD &&
    configuration !== MechConfiguration.QUADVEE
  )
    return location;
  return (
    quadSections.get(location.toLowerCase().replaceAll(' ', '_')) ?? location
  );
}

/** One exterior item: adjoining cells of a single tool on the actual frame. */
export interface IRecordedItem {
  readonly location: MechLocation;
  readonly name: string;
  readonly slots: readonly number[];
}

/** Group adjoining cells of a single tool. Unbound gun fragments never
 * produce another gun. Jump jet cells come back apart, because how many
 * cells make one jet depends on the unit's tonnage and jet type. */
export function recordedItems(
  cells: readonly IRecordedFitting[],
  configuration: MechConfiguration = MechConfiguration.BIPED,
): {
  readonly items: readonly IRecordedItem[];
  readonly jets: readonly IRecordedFitting[];
} {
  const items: { location: MechLocation; name: string; slots: number[] }[] = [];
  const jets: IRecordedFitting[] = [];
  for (const cell of [...cells].sort(
    (a, b) => a.location.localeCompare(b.location) || a.slotIndex - b.slotIndex,
  )) {
    const { name, slotIndex } = cell;
    const location = onFrame(cell.location, configuration);
    if (slotIndex >= LOCATION_SLOT_COUNTS[location]) continue;
    const family = exteriorKind(name);
    if (!family) continue;
    if (family === 'jump') {
      jets.push({ ...cell, location });
      continue;
    }
    const last = items[items.length - 1];
    if (
      last?.name === name &&
      last.location === location &&
      last.slots[last.slots.length - 1] + 1 === slotIndex
    ) {
      last.slots.push(slotIndex);
      continue;
    }
    items.push({ location, name, slots: [slotIndex] });
  }
  return { items, jets };
}

/** Jet counts use the Workshop's source-cell rules. */
export async function recordedMounts(
  cells: readonly IRecordedFitting[],
  tonnage: number,
  configuration: MechConfiguration = MechConfiguration.BIPED,
  placement: readonly IMiniatureMount[] = [],
): Promise<readonly IMiniatureMount[]> {
  const { items, jets } = recordedItems(cells, configuration);
  const mounts: IMiniatureMount[] = items.map(({ location, name, slots }) => {
    const [slotIndex] = slots;
    // A session cell loses its rear tag. Recover only the facing of this
    // particular item from the same slot, never inventory or a new location.
    const key = normalizeWeaponKey(name);
    const matches = placement.filter(
      (m) =>
        m.location === location &&
        m.slots?.includes(slotIndex) &&
        (normalizeWeaponKey(m.equipmentId) === key ||
          normalizeWeaponKey(m.name) === key),
    );
    return {
      instanceId: 'recorded:' + location + ':' + slotIndex,
      equipmentId: name,
      name,
      location,
      slots: [...slots],
      isRearMounted:
        matches.length === 1 ? matches[0].isRearMounted : undefined,
    };
  });
  if (jets.length) {
    const { recordedJetMounts } =
      await import('../miniatureWorkshop/loadout/stock/sourceCellMounts');
    mounts.push(...recordedJetMounts(tonnage, jets));
  }
  return mounts;
}
