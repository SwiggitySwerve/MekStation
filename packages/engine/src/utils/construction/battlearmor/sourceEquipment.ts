/**
 * Pinned Battle Armor BLK equipment line parsing, rounding, and DWP ammo linking.
 *
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - `BLKBattleArmorFile.java:213-254` (location tags, DWP/SSWM/APM/Shots/SIZE qualifiers)
 * - `RoundWeight.java:52,58,62-68,119-121` (`NEXT_KG` & `NEAREST_KG`)
 * - `MekFileParser.java:670-699`, `Entity.java:5400-5459`, `Mounted.java:1323-1333`
 */

import { BattleArmorLocation } from '@/types/construction/UnitLocation';

/**
 * BLKFile.java:1039-1059 and BattleArmor.java:274-276 distinguish the shared
 * squad/point block, slotless gear and each numbered trooper. Only the legacy
 * text writer preserves the original digits. Squad size is checked by callers.
 */
export function battleArmorEquipmentBlock(unitLocation?: string):
  | { readonly kind: 'squad' | 'slotless' }
  | {
      readonly kind: 'trooper';
      readonly index: number;
      readonly digits: string;
    }
  | undefined {
  const name = unitLocation?.trim().toLowerCase();
  if (name === undefined || name === 'squad' || name === 'point')
    return { kind: 'squad' };
  if (name === 'none') return { kind: 'slotless' };
  const digits = /^trooper\s+(\d+)$/.exec(name)?.[1];
  return digits === undefined
    ? undefined
    : { kind: 'trooper', index: Number.parseInt(digits, 10), digits };
}

/** Java `BattleArmor.MOUNT_LOC_*` constants (`BattleArmor.java:64-68`). */
export type BAMountLoc = 'NONE' | 'BODY' | 'LA' | 'RA' | 'TU';

/**
 * The one owner of the four suit-mount line tokens (`:Body`, `:LA`, `:RA`,
 * `:TU`) and the editor location each sets, in the order
 * `BLKBattleArmorFile.java:215-227` reads them; `BLKFile.java:1511-1522` writes
 * the same tokens. The squad and leg editor locations have no token.
 *
 * Out of scope: the entity location (`unitLocation`: `Squad`, `Point` or
 * `Trooper N`) is the equipment block a line sits in, not a line token
 * (`BLKFile.java:1039-1059`), and the `:DWP`, `:SSWM`, `:APM`, `:Shots<n>#`
 * and `:SIZE:` qualifiers belong to `parseBattleArmorEquipmentLine`.
 */
const BA_SUIT_MOUNTS: Readonly<
  Record<
    Exclude<BAMountLoc, 'NONE'>,
    { readonly token: string; readonly location: BattleArmorLocation }
  >
> = {
  BODY: { token: ':Body', location: BattleArmorLocation.BODY },
  LA: { token: ':LA', location: BattleArmorLocation.LEFT_ARM },
  RA: { token: ':RA', location: BattleArmorLocation.RIGHT_ARM },
  TU: { token: ':TU', location: BattleArmorLocation.TURRET },
};
const BA_SUIT_MOUNT_ENTRIES = Object.entries(BA_SUIT_MOUNTS) as [
  Exclude<BAMountLoc, 'NONE'>,
  (typeof BA_SUIT_MOUNTS)[Exclude<BAMountLoc, 'NONE'>],
][];

/** The BLK line token of a suit mount; none for `MOUNT_LOC_NONE`. */
export function battleArmorMountLocToken(mountLoc: BAMountLoc): string {
  return mountLoc === 'NONE' ? '' : BA_SUIT_MOUNTS[mountLoc].token;
}

/** The editor location of a suit mount; undefined for `MOUNT_LOC_NONE`. */
export function battleArmorMountLocLocation(
  mountLoc: BAMountLoc,
): BattleArmorLocation | undefined {
  return mountLoc === 'NONE' ? undefined : BA_SUIT_MOUNTS[mountLoc].location;
}

/** The suit mount of an editor location; `NONE` for squad, legs or none. */
export function battleArmorLocationMountLoc(
  location: BattleArmorLocation | undefined,
): BAMountLoc {
  return (
    BA_SUIT_MOUNT_ENTRIES.find(
      ([, mount]) => mount.location === location,
    )?.[0] ?? 'NONE'
  );
}

export type BAMountKind = 'weapon' | 'misc' | 'ammo';

export interface ParsedBAMountLine {
  readonly rawLine: string;
  /** Java entity location: `0` = `LOC_SQUAD`, `1..6` = `LOC_TROOPER_N`. */
  readonly entityLocation: number;
  readonly mountLoc: BAMountLoc;
  readonly dwpMounted: boolean;
  readonly sswMounted: boolean;
  readonly apmMounted: boolean;
  readonly shots?: number;
  readonly size: number;
  readonly hasExplicitSize: boolean;
  readonly equipName: string;
  readonly parseError?: string;
}

export interface ResolvedBAMount {
  readonly parsed: ParsedBAMountLine;
  readonly kind: BAMountKind;
  readonly catalogId: string;
  /**
   * Final mounted tonnage in metric tons (after variable rules and `:DWP`/`:SSWM`
   * `RoundWeight.NEXT_KG` for weapons/misc, or base unrounded ammo tonnage before
   * link-dependent DWP/SSWM modifier for ammo).
   */
  readonly tonnage: number;
  /** True when `TestBattleArmor.getWeightMiscEquip` skips this item by flag. */
  readonly excludedMisc: boolean;
  /** True when this weapon is intrinsically one-shot (`F_ONE_SHOT`). */
  readonly isOneShotWeapon: boolean;
  /** Shared `ammoType:rackSize` pool for weapon/ammo link matching. */
  readonly ammoPool?: string;
}

export type BAMountResolutionResult =
  | { readonly ok: true; readonly mount: ResolvedBAMount }
  | {
      readonly ok: false;
      readonly reason: string;
      readonly parsed: ParsedBAMountLine;
    };

/** Parse one BLK Battle Armor equipment line (`BLKBattleArmorFile.java:213-254`). */
export function parseBattleArmorEquipmentLine(
  rawLine: string,
  entityLocation: number,
): ParsedBAMountLine {
  let line = rawLine;
  let mountLoc: BAMountLoc = 'NONE';
  for (const [loc, { token }] of BA_SUIT_MOUNT_ENTRIES) {
    if (!line.includes(token)) continue;
    mountLoc = loc;
    line = line.replaceAll(token, '');
    break;
  }

  const dwpMounted = line.includes(':DWP');
  line = line.replaceAll(':DWP', '');

  const sswMounted = line.includes(':SSWM');
  line = line.replaceAll(':SSWM', '');

  const apmMounted = line.includes(':APM');
  line = line.replaceAll(':APM', '');

  let shots: number | undefined;
  let parseError: string | undefined;
  if (line.includes(':Shots')) {
    const start = line.indexOf(':Shots');
    const end = line.indexOf('#');
    if (end < start + ':Shots'.length) {
      parseError = `${rawLine}: malformed :Shots<n># qualifier`;
    } else {
      const shotToken = line.slice(start, end + 1);
      const numStr = shotToken.replace(':Shots', '').replace('#', '');
      const parsedShots = Number.parseInt(numStr, 10);
      if (!/^[+-]?\d+$/.test(numStr) || !Number.isFinite(parsedShots)) {
        parseError = `${rawLine}: non-integer :Shots qualifier`;
      } else {
        shots = parsedShots;
        line = line.replaceAll(shotToken, '');
      }
    }
  }

  let size = 0;
  let hasExplicitSize = false;
  const sizeIndex = line.toUpperCase().indexOf(':SIZE:');
  if (sizeIndex > 0) {
    const sizeStr = line.slice(sizeIndex + 6).trim();
    const parsedSize = Number(sizeStr);
    if (sizeStr === '' || !Number.isFinite(parsedSize)) {
      parseError = parseError ?? `${rawLine}: non-numeric :SIZE: qualifier`;
    } else {
      size = parsedSize;
      hasExplicitSize = true;
    }
    line = line.slice(0, sizeIndex);
  }

  return {
    rawLine,
    entityLocation,
    mountLoc,
    dwpMounted,
    sswMounted,
    apmMounted,
    shots,
    size,
    hasExplicitSize,
    equipName: line.trim(),
    ...(parseError ? { parseError } : {}),
  };
}

/** Every non-empty line of the squad (or Clan point) block, then of troopers 1 to `squadSize`. */
export function parseSquadEquipmentLines(
  equipmentByLocation: Readonly<Record<string, readonly string[]>> | undefined,
  isClanChassis: boolean,
  squadSize: number,
): ParsedBAMountLine[] {
  const blocks = new Map<string, readonly string[]>();
  for (const [key, lines] of Object.entries(equipmentByLocation ?? {})) {
    blocks.set(key.trim().toLowerCase(), lines);
  }
  const names = [isClanChassis ? 'point' : 'squad'];
  for (let trooper = 1; trooper <= squadSize; trooper++) {
    names.push(`trooper ${trooper}`);
  }
  return names
    .flatMap((name, entityLocation) =>
      (blocks.get(name) ?? []).map((rawLine) =>
        parseBattleArmorEquipmentLine(rawLine, entityLocation),
      ),
    )
    .filter((line) => line.equipName || line.parseError);
}

export interface BattleArmorContractMountSpec {
  readonly id: string;
  readonly name?: string;
  readonly isDWPMounted?: boolean;
  readonly isSquadSupportWeapon?: boolean;
  readonly shots?: number;
  readonly size?: number;
}

export interface BattleArmorContractMountQualifiers {
  readonly isDWPMounted?: true;
  readonly isSquadSupportWeapon?: true;
  readonly shots?: number;
  readonly size?: number;
}

/**
 * Single owner encoding structured BA contract mount qualifiers onto the
 * editor mount's `equipmentId` (`BLKBattleArmorFile.java:213-254`,
 * `BLKFile.java:1499-1535`, pin `48fcb2f64a1b3f2d575707ce5653dad64927b587`).
 * Avoids duplicating qualifiers already present on raw-BLK imported names and
 * rejects negative/non-finite shot counts or sizes.
 */
export function encodeBattleArmorMountEquipmentId(
  item: BattleArmorContractMountSpec,
): string {
  if (
    item.shots !== undefined &&
    (!Number.isInteger(item.shots) || item.shots < 0)
  ) {
    throw new TypeError(`Invalid Battle Armor mount shots: ${item.shots}`);
  }
  if (
    item.size !== undefined &&
    (!Number.isFinite(item.size) || item.size < 0)
  ) {
    throw new TypeError(`Invalid Battle Armor mount size: ${item.size}`);
  }
  const rawName = item.name ?? item.id;
  const existing = parseBattleArmorEquipmentLine(rawName, 0);
  return [
    rawName,
    ...(item.isDWPMounted && !existing.dwpMounted ? ['DWP'] : []),
    ...(item.isSquadSupportWeapon && !existing.sswMounted ? ['SSWM'] : []),
    ...(item.shots !== undefined && existing.shots === undefined
      ? [`Shots${item.shots}#`]
      : []),
    ...(item.size !== undefined && !existing.hasExplicitSize
      ? [`SIZE:${item.size}`]
      : []),
  ].join(':');
}

/**
 * Single owner extracting structured BA contract qualifiers (`isDWPMounted`,
 * `isSquadSupportWeapon`, `shots`, `size`) from an editor mount's `equipmentId`
 * and `name` (`BLKBattleArmorFile.java:213-254`, `BLKFile.java:1499-1535`).
 * Rejects malformed or negative `:Shots<n>#` / `:SIZE:<n>` qualifiers.
 */
export function extractBattleArmorMountContractQualifiers(mount: {
  readonly equipmentId: string;
  readonly name: string;
}): BattleArmorContractMountQualifiers {
  const parsedId = parseBattleArmorEquipmentLine(mount.equipmentId, 0);
  if (parsedId.parseError) {
    throw new TypeError(parsedId.parseError);
  }
  const parsedName = parseBattleArmorEquipmentLine(mount.name, 0);
  if (parsedName.parseError) {
    throw new TypeError(parsedName.parseError);
  }
  const dwpMounted = parsedId.dwpMounted || parsedName.dwpMounted;
  const sswMounted = parsedId.sswMounted || parsedName.sswMounted;
  const shots = parsedId.shots ?? parsedName.shots;
  const hasExplicitSize =
    parsedId.hasExplicitSize || parsedName.hasExplicitSize;
  const size = parsedId.hasExplicitSize ? parsedId.size : parsedName.size;

  if (shots !== undefined && (!Number.isInteger(shots) || shots < 0)) {
    throw new TypeError(
      `${mount.equipmentId}: negative or non-integer :Shots qualifier (${shots})`,
    );
  }
  if (hasExplicitSize && (!Number.isFinite(size) || size < 0)) {
    throw new TypeError(
      `${mount.equipmentId}: negative or non-finite :SIZE: qualifier (${size})`,
    );
  }

  return {
    ...(dwpMounted ? { isDWPMounted: true as const } : {}),
    ...(sswMounted ? { isSquadSupportWeapon: true as const } : {}),
    ...(shots !== undefined ? { shots } : {}),
    ...(hasExplicitSize ? { size } : {}),
  };
}

/**
 * Reproduce `MekFileParser.postLoadInit` (`MekFileParser.java:670-699`) and
 * `Entity.loadAllWeapons` (`Entity.java:5400-5459`) ammo->weapon `linkedBy`
 * links so `TestBattleArmor.getWeightAmmo` (`TestBattleArmor.java:1272`) knows
 * which ammo bins are linked to a DWP weapon.
 */
export function resolveBattleArmorDwpAmmoLinks(
  mounts: readonly ResolvedBAMount[],
): ReadonlyMap<ResolvedBAMount, boolean> {
  const weapons = mounts.filter((m) => m.kind === 'weapon');
  const ammoList = mounts.filter((m) => m.kind === 'ammo');

  // Mounted.setLinked (Mounted.java:1323-1333) updates ammo.linkedBy without
  // clearing a previously linked ammo bin's linkedBy reference.
  const weaponLinked = new Map<ResolvedBAMount, ResolvedBAMount>();
  const ammoLinkedBy = new Map<ResolvedBAMount, ResolvedBAMount>();

  const poolsMatch = (ammo: ResolvedBAMount, weapon: ResolvedBAMount) =>
    ammo.ammoPool !== undefined &&
    weapon.ammoPool !== undefined &&
    ammo.ammoPool === weapon.ammoPool &&
    (ammo.parsed.shots ?? 0) > 0;

  for (const ammo of ammoList) {
    if (!ammo.parsed.dwpMounted) continue;
    for (const weapon of weapons) {
      if (
        weapon.parsed.dwpMounted &&
        !weaponLinked.has(weapon) &&
        poolsMatch(ammo, weapon)
      ) {
        weaponLinked.set(weapon, ammo);
        ammoLinkedBy.set(ammo, weapon);
        break;
      }
    }
    if (!ammoLinkedBy.has(ammo)) {
      for (const weapon of weapons) {
        if (weapon.parsed.dwpMounted && poolsMatch(ammo, weapon)) {
          weaponLinked.set(weapon, ammo);
          ammoLinkedBy.set(ammo, weapon);
          break;
        }
      }
    }
  }

  for (const weapon of weapons) {
    if (weapon.isOneShotWeapon || weapon.ammoPool === undefined) continue;
    for (const ammo of ammoList) {
      if (poolsMatch(ammo, weapon)) {
        weaponLinked.set(weapon, ammo);
        ammoLinkedBy.set(ammo, weapon);
        break;
      }
    }
  }

  const result = new Map<ResolvedBAMount, boolean>();
  for (const ammo of ammoList) {
    result.set(ammo, ammoLinkedBy.get(ammo)?.parsed.dwpMounted === true);
  }
  return result;
}
