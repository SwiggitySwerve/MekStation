/**
 * Compact inventory for the read-only sheet and print. The editor still owns
 * individual mounts and the original unit locations.
 * @spec openspec/specs/record-sheet-export/spec.md
 */
import type { IBattleArmorMountedEquipment } from '@/types/unit/PersonnelInterfaces';

import { BattleArmorLocation } from '@/types/construction/UnitLocation';
import { trooperOfMount } from '@/utils/construction/battlearmor/battleArmorMounts';
import {
  extractBattleArmorMountContractQualifiers,
  parseBattleArmorEquipmentLine,
} from '@/utils/construction/battlearmor/sourceEquipment';

import type { ISimpleEquipmentInput } from './simpleEquipmentMapper';

interface IMountGroup {
  readonly item: ISimpleEquipmentInput;
  readonly counts: Map<number | undefined, number>;
}

function suitNumbers(suits: number[], separator: string): string {
  const groups: string[] = [];
  for (let i = 0; i < suits.length; i++) {
    const start = suits[i];
    while (suits[i + 1] === suits[i] + 1) i++;
    groups.push(start === suits[i] ? String(start) : `${start}–${suits[i]}`);
  }
  return groups.join(separator);
}

function assignedRows({ item, counts }: IMountGroup): ISimpleEquipmentInput[] {
  const shared = counts.get(undefined);
  if (shared !== undefined) return [{ ...item, quantity: shared }];

  const byCount = new Map<number, number[]>();
  for (const [suit, count] of counts) {
    if (suit === undefined) continue;
    const suits = byCount.get(count) ?? [];
    suits.push(suit);
    byCount.set(count, suits);
  }
  return [...byCount].map(([count, suits]) => {
    suits.sort((a, b) => a - b);
    const who = suits.length === 1 ? 'Trooper' : 'Troopers';
    const showEach = count > 1 && suits.length > 1;
    return {
      ...item,
      quantity: count * suits.length,
      location: `${who} ${suitNumbers(suits, ', ')} · ${item.location}${showEach ? ' · ' + count + ' each' : ''}`,
      locationAbbr: `T${suitNumbers(suits, ',')} ${item.locationAbbr}${showEach ? ' ×' + count : ''}`,
    };
  });
}

/**
 * MegaMek 48fcb2f6, BattleArmor.java:79-86,292-294,325-332 and
 * BLKBattleArmorFile.java:213-254. Entity location and suit mount differ.
 * Group equivalent mounts as in MegaMekLab 62bf1936, InventoryWriter.java:
 * 153-170,309-374. Keep per-mount shot counts and each suit's multiplicity.
 */
export function battleArmorInventory(
  mounts: readonly IBattleArmorMountedEquipment[],
): ISimpleEquipmentInput[] {
  const groups = new Map<string, IMountGroup>();
  for (const mount of mounts) {
    const suit = trooperOfMount(mount);
    const key = JSON.stringify([
      mount.equipmentId,
      mount.name,
      mount.location,
      suit === undefined ? ['shared', mount.unitLocation] : 'personal',
      mount.isAPMount,
      mount.isTurretMounted,
      mount.isModular,
    ]);
    let group = groups.get(key);
    if (!group) {
      const { isDWPMounted, isSquadSupportWeapon, shots, size } =
        extractBattleArmorMountContractQualifiers(mount);
      const { equipName, apmMounted } = parseBattleArmorEquipmentLine(
        mount.equipmentId,
        0,
      );
      const labels: [string, string][] = [];
      if (mount.location !== BattleArmorLocation.SQUAD)
        labels.push([mount.location, mount.location]);
      if (isDWPMounted) labels.push(['Detachable Pack', 'DWP']);
      if (isSquadSupportWeapon) labels.push(['Squad Support', 'SSWM']);
      if (apmMounted || mount.isAPMount)
        labels.push(['Anti-Personnel Mount', 'APM']);
      if (mount.isModular) labels.push(['Modular', 'Mod']);
      if (size !== undefined) labels.push([`Size ${size}`, `Size ${size}`]);
      if (!labels.length) labels.push([mount.location, mount.location]);
      group = {
        item: {
          id: mount.id,
          equipmentId: equipName,
          name: parseBattleArmorEquipmentLine(mount.name, 0).equipName,
          location: labels.map(([label]) => label).join(' · '),
          locationAbbr: labels.map(([, abbr]) => abbr).join(' '),
          ...(shots !== undefined ? { isAmmo: true, ammoCount: shots } : {}),
        },
        counts: new Map(),
      };
      groups.set(key, group);
    }
    group.counts.set(suit, (group.counts.get(suit) ?? 0) + 1);
  }
  return [...groups.values()].flatMap(assignedRows);
}
