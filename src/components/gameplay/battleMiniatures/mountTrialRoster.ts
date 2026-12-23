/** Compare disclosed rows with the complete weapon list that a prepared
 * weapon mount was approved for. Keep duplicate mounts and ignore roster
 * order. Facing comes from a disclosed arc or the design's own stock record,
 * never from geometry. This module owns the rule that matches a disclosed
 * weapon row to a stock mount, for the signature and the fitted body alike.
 * @spec openspec/changes/render-battle-miniatures/specs/tactical-map-interface/spec.md
 */
import { sha256 } from 'js-sha256';

import type { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import { mapMechLocation } from '@/services/units/unitLoaderService/componentMappers';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import { FiringArc } from '@/types/gameplay';
import { normalizeWeaponKey } from '@/utils/effects/weaponEffectMap';
import { isTagDesignatorWeapon } from '@/utils/gameplay/designatorMarkers';
import { weaponTypeFromMountId } from '@/utils/gameplay/weaponTypeText';

import type { IMountTrial } from '../miniatureAssets/pack';
import type { IMiniatureMount } from '../miniatureWorkshop/loadout/types';
import type { IBodyRequest } from './requests';

import { isDepictedList } from '../miniatureAssets/depicted';
import { recordedItems } from './recordedFittings';

type Row = NonNullable<IBodyRequest['weapons']>[number];

/** Some labels describe the combat equivalent. Use a more specific visual
 * identity only when the disclosed mount id and its label agree on the
 * weapon, rack size, and exact stock design. Never parse an arbitrary suffix. */
export function visualKey(id: string, name: string, designId?: string): string {
  const key = normalizeWeaponKey(name);
  if (!designId || !id.startsWith(designId + '-')) return key;
  const local = id.slice(designId.length + 1);
  const type = weaponTypeFromMountId(local);
  if (local === type || !/^[1-9]\d*$/.test(local.slice(type.length + 1)))
    return key;
  if (/^[ls]rt-\d+$/.test(type) && type.replace('rt-', 'rm-') === key)
    return type;
  if (
    type === 'prototype-' + key ||
    type === 'primitive-prototype-' + key ||
    type === key + '-os' ||
    type === key + '-i-os'
  )
    return type;
  return key;
}

/** Whether a stock mount is the same weapon in the same place as a disclosed
 * row with this visual key. Facing is the caller's decision. */
export function stockWeaponMatches(
  mount: IMiniatureMount,
  location: MechLocation,
  key: string,
): boolean {
  return (
    mount.location === location &&
    mount.category !== EquipmentCategory.AMMUNITION &&
    key !== '' &&
    (normalizeWeaponKey(mount.name) === key ||
      normalizeWeaponKey(mount.equipmentId) === key ||
      (key.startsWith('prototype-') &&
        normalizeWeaponKey(mount.name) === key + '-cp'))
  );
}

/** Today's row format and hash. Any row without a valid id, name, location
 * or facing leaves the roster without a signature. The name goes in
 * without its "(Clan)" label: released mounts were approved before a mixed
 * design's weapons carried one, and the row id already names the design.
 * TAG and C3 masters stay out: mounts were approved before they were weapons. */
function rosterHash(
  weapons: IBodyRequest['weapons'],
  arcOf: (row: Row, location: MechLocation) => FiringArc | null | undefined,
): string | undefined {
  const guns = weapons?.filter((row) => !isTagDesignatorWeapon(row));
  if (!guns?.length) return;
  const ids = new Set<string>();
  const rows: string[] = [];
  for (const row of guns) {
    const { id, name, location } = row;
    const where = typeof location === 'string' && mapMechLocation(location);
    if (!id || !name || !where || ids.has(id)) return;
    ids.add(id);
    const arc = arcOf(row, where);
    if (arc === undefined) return;
    const weapon = name.replace(/ \(Clan\)$/, '');
    rows.push(JSON.stringify([id, weapon, where, arc]));
  }
  return sha256(JSON.stringify(rows.sort()));
}

/**
 * @deprecated Treats every omitted arc as Front, so a forward-firing mount
 * would match a rear-armed design. Use `mountSignature`. Kept only for the
 * offline importer, verifier and recipe builder until they migrate.
 */
export function mountTrialRoster(
  weapons: IBodyRequest['weapons'],
): string | undefined {
  return rosterHash(weapons, ({ mountingArc }) =>
    mountingArc === undefined ? FiringArc.Front : mountingArc,
  );
}

/** Facing of an arc-less row from the design's stock record: Rear or Front
 * only when every matching stock mount agrees, otherwise unresolved. */
function stockFacing(
  row: Row,
  location: MechLocation,
  stockMounts: readonly IMiniatureMount[],
  designId?: string,
): FiringArc | undefined {
  const key = visualKey(row.id, row.name, designId);
  const facing = new Set(
    stockMounts
      .filter((mount) => stockWeaponMatches(mount, location, key))
      .map((mount) => mount.isRearMounted),
  );
  if (facing.size !== 1) return;
  const [rear] = facing;
  if (rear === true) return FiringArc.Rear;
  if (rear === false) return FiringArc.Front;
  return undefined;
}

/** Signature v2 of a disclosed roster. An explicit arc is used as given; an
 * omitted arc comes from `stockMounts`, the design's own stock record. A
 * mixed, unknown or unmatched facing gives no signature, so no mount loads.
 * Pass the stock design id so prototype, one-shot and streak rows match as
 * the fitted body matches them. All-forward rosters hash as before. */
export function mountSignature(
  rows: IBodyRequest['weapons'],
  stockMounts: readonly IMiniatureMount[],
  designId?: string,
): string | undefined {
  return rosterHash(rows, (row, location) =>
    row.mountingArc !== undefined
      ? row.mountingArc
      : stockFacing(row, location, stockMounts, designId),
  );
}

export { isDepictedList };

const fittingKey = (location: string, name: string) =>
  JSON.stringify([location, normalizeWeaponKey(name)]);

/** Every item a mount depicts must be among the fittings the viewer was
 * shown, by mapped location and normalized name, as often as depicted.
 * Fittings the mount does not depict are allowed. Counts are per item, as
 * `recordedItems` groups adjoining cells, so one three-slot hatchet never
 * satisfies two depicted hatchets. Jump jets are not items there, so a
 * depicted jet never loads. A malformed list never loads. */
export function depictedFittingsShown(
  depicted: IMountTrial['depicted'],
  fittings: IBodyRequest['fittings'],
): boolean {
  if (depicted === undefined) return true;
  if (!isDepictedList(depicted)) return false;
  if (!depicted.length) return true;
  if (!fittings) return false;
  const shown = new Map<string, number>();
  for (const { location, name } of recordedItems(fittings).items) {
    const key = fittingKey(location, name);
    shown.set(key, (shown.get(key) ?? 0) + 1);
  }
  for (const { location, name } of depicted) {
    const where = mapMechLocation(location);
    if (!where) return false;
    const key = fittingKey(where, name);
    const left = shown.get(key) ?? 0;
    if (left < 1) return false;
    shown.set(key, left - 1);
  }
  return true;
}
