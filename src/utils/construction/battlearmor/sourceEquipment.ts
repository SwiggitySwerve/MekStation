/**
 * Pinned Battle Armor BLK equipment line parsing, rounding, and DWP ammo linking.
 *
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - `BLKBattleArmorFile.java:213-254` (location tags, DWP/SSWM/APM/Shots/SIZE qualifiers)
 * - `RoundWeight.java:52,58,62-68,119-121` (`NEXT_KG` & `NEAREST_KG`)
 * - `MekFileParser.java:670-699`, `Entity.java:5400-5459`, `Mounted.java:1323-1333`
 */

/** Java `BattleArmor.MOUNT_LOC_*` constants (`BattleArmor.java:64-68`). */
export type BAMountLoc = 'NONE' | 'BODY' | 'LA' | 'RA' | 'TU';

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
  if (line.includes(':Body')) {
    mountLoc = 'BODY';
    line = line.replaceAll(':Body', '');
  } else if (line.includes(':LA')) {
    mountLoc = 'LA';
    line = line.replaceAll(':LA', '');
  } else if (line.includes(':RA')) {
    mountLoc = 'RA';
    line = line.replaceAll(':RA', '');
  } else if (line.includes(':TU')) {
    mountLoc = 'TU';
    line = line.replaceAll(':TU', '');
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
