/**
 * Core pinned Battle Armor critical-slot and unallocated-equipment evaluation
 * (`TestBattleArmor.java:94-100,662-966`, `BattleArmor.java:1640-1759`,
 * pin `48fcb2f64`).
 */

import { plural } from '@/utils/formatting/plural';
import { itemAt } from '@/utils/indexed';

import type { ResolvedBACriticalMount } from './sourceCriticalCatalog';

import {
  ACTIVE_MOUNT_LOCS,
  MOUNT_LOC_LABELS,
  buildBattleArmorCarrierLinks,
  collectDwpCarrierIssues,
  collectManipulatorIssues,
  type ActiveMountLoc,
  type BACarrierLinks,
  type BattleArmorCriticalIssue,
} from './sourceCriticalCarriers';

export interface BattleArmorLocationCapacities {
  readonly BODY: number;
  readonly LA: number;
  readonly RA: number;
  /** Undefined when turret capacity is unavailable on an `IBattleArmor` projection. */
  readonly TU: number | undefined;
}

export interface BattleArmorSourceCriticalResult {
  readonly isValid: boolean;
  readonly issues: readonly BattleArmorCriticalIssue[];
  readonly errors: readonly string[];
  /** Explicit non-fatal metadata or header gaps (never invented constants). */
  readonly gaps: readonly string[];
  /** Equipment lines whose critical-slot metadata could not be resolved. */
  readonly unresolved: readonly string[];
  /** Resolved slot capacities per BA mount location, when header fields permit. */
  readonly capacities?: BattleArmorLocationCapacities;
  /** Present when the BLK document cannot be evaluated as Battle Armor. */
  readonly unavailable?: string;
}

export interface CoreCriticalEvaluationInput {
  readonly squadSize: number;
  readonly weightClass: number;
  readonly isQuad: boolean;
  readonly isClanChassis: boolean;
  readonly turretCapacity: number | null;
  readonly modularTurret: boolean;
  readonly mounts: readonly ResolvedBACriticalMount[];
  readonly unresolved: readonly string[];
  readonly initialGaps: readonly string[];
}

// TestBattleArmor.java:94,100: BA ammo shots per critical slot.
export const NUM_SHOTS_PER_CRIT = 4;
export const NUM_SHOTS_PER_CRIT_TA = 8;

/** Pinned Battle Armor slot capacities (`BattleArmor.java:1640-1709`). */
export function getBattleArmorMountSlotCapacities(input: {
  readonly weightClass: number;
  readonly isQuad: boolean;
  /** Number of turret slots (`0` when absent); pass `null` when unavailable. */
  readonly turretCapacity?: number | null;
  readonly modularTurret?: boolean;
}): BattleArmorLocationCapacities {
  const tu =
    input.turretCapacity === null ? undefined : (input.turretCapacity ?? 0);
  const armCrits = input.isQuad
    ? 0
    : input.weightClass <= 1
      ? 2
      : input.weightClass <= 3
        ? 3
        : 4;

  let bodyCrits: number;
  if (input.isQuad) {
    const turretDeduction =
      tu !== undefined && tu > 0 ? (input.modularTurret ? 2 : 1) : 0;
    const baseBody = itemAt(
      [0, 5, 7, 9, 11],
      Math.min(4, Math.max(0, input.weightClass)),
    );
    bodyCrits = input.weightClass === 0 ? 0 : baseBody - turretDeduction;
  } else {
    bodyCrits = input.weightClass === 0 ? 2 : input.weightClass <= 2 ? 4 : 6;
  }

  return { BODY: bodyCrits, LA: armCrits, RA: armCrits, TU: tu };
}

/** `BattleArmor.getNumAllowedAntiMekWeapons` (`BattleArmor.java:1716-1728`). */
function allowedAntiMekWeapons(loc: ActiveMountLoc, isQuad: boolean): number {
  if (loc === 'LA' || loc === 'RA') return 1;
  return isQuad ? 4 : 2;
}

/** `BattleArmor.getNumAllowedAntiPersonnelWeapons` (`BattleArmor.java:1735-1759`). */
function allowedAntiPersonnelWeapons(
  loc: ActiveMountLoc,
  trooper: number,
  isQuad: boolean,
  mounts: readonly ResolvedBACriticalMount[],
): number {
  if (loc === 'LA' || loc === 'RA') {
    const hasAntiMek = mounts.some(
      (m) =>
        m.kind === 'weapon' &&
        !m.isInfantryWeapon &&
        m.parsed.mountLoc === loc &&
        (m.parsed.entityLocation === 0 || m.parsed.entityLocation === trooper),
    );
    return hasAntiMek ? 1 : 2;
  }
  return loc === 'BODY' ? (isQuad ? 4 : 2) : 0;
}

/** An infantry weapon on no AP mount or armored glove; it joins no count. */
function lacksApMount(
  mount: ResolvedBACriticalMount,
  linkedBy: BACarrierLinks['linkedBy'],
): boolean {
  return mount.isInfantryWeapon && !linkedBy.has(mount);
}

export interface BattleArmorWeaponCount {
  readonly used: number;
  readonly max: number;
}

export interface BattleArmorWeaponLimit {
  readonly antiMek: BattleArmorWeaponCount;
  readonly antiPersonnel: BattleArmorWeaponCount;
}

/**
 * Anti-Mek and anti-personnel count and limit of every suit place, one entry
 * per trooper with index 0 for the whole squad (`TestBattleArmor.java:813-838,
 * 879-924`, `BattleArmor.java:1716-1759`). A squad-block mount counts for
 * every entry, except that a squad-block infantry weapon is not an anti-Mek
 * weapon; a trooper's own weapon of any kind is. Squad support weapons count
 * like any other weapon. Anti-personnel counts AP mounts and armored gloves,
 * not the weapons in them. Turret mounts are added to Body; TU reports the
 * turret's own count against Body's limit, which it shares. A mount on no suit
 * place counts nowhere.
 */
export function battleArmorTrooperWeaponLimits(input: {
  readonly squadSize: number;
  readonly isQuad: boolean;
  readonly mounts: readonly ResolvedBACriticalMount[];
  readonly linkedBy: BACarrierLinks['linkedBy'];
}): readonly Readonly<Record<ActiveMountLoc, BattleArmorWeaponLimit>>[] {
  const { squadSize, isQuad, mounts, linkedBy } = input;
  const counts = Array.from({ length: squadSize + 1 }, () => ({
    am: { BODY: 0, RA: 0, LA: 0, TU: 0 },
    ap: { BODY: 0, RA: 0, LA: 0, TU: 0 },
  }));
  for (const m of mounts) {
    const { mountLoc, entityLocation } = m.parsed;
    if (mountLoc === 'NONE' || lacksApMount(m, linkedBy)) continue;
    if (entityLocation > 0 && entityLocation <= squadSize) {
      const count = itemAt(counts, entityLocation);
      if (m.kind === 'weapon') count.am[mountLoc]++;
      if (m.isApMount) count.ap[mountLoc]++;
    } else if (entityLocation === 0) {
      for (const count of counts) {
        if (m.kind === 'weapon' && !m.isInfantryWeapon) count.am[mountLoc]++;
        if (m.isApMount) count.ap[mountLoc]++;
      }
    }
  }
  return counts.map(({ am, ap }, trooper) => {
    am.BODY += am.TU;
    ap.BODY += ap.TU;
    const limit = (loc: ActiveMountLoc): BattleArmorWeaponLimit => {
      const place = loc === 'TU' ? 'BODY' : loc;
      return {
        antiMek: { used: am[loc], max: allowedAntiMekWeapons(place, isQuad) },
        antiPersonnel: {
          used: ap[loc],
          max: allowedAntiPersonnelWeapons(place, trooper, isQuad, mounts),
        },
      };
    };
    return {
      BODY: limit('BODY'),
      RA: limit('RA'),
      LA: limit('LA'),
      TU: limit('TU'),
    };
  });
}

export function evaluateBattleArmorCriticalsCore(
  input: CoreCriticalEvaluationInput,
): BattleArmorSourceCriticalResult {
  const issues: BattleArmorCriticalIssue[] = [];
  const capacities = getBattleArmorMountSlotCapacities(input);
  const { linked, linkedBy, dwpAmmoLinked } = buildBattleArmorCarrierLinks(
    input.mounts,
    input.squadSize,
  );

  // Unallocated equipment (TestBattleArmor.java:663-673, 931-966).
  for (const m of input.mounts) {
    if (m.parsed.mountLoc !== 'NONE') continue;
    if (
      m.criticalSlots === 0 &&
      !(m.isInfantryWeapon && !m.parsed.apmMounted)
    ) {
      continue;
    }
    if (linked.get(m)?.isDwp || linkedBy.get(m)?.isDwp) continue;
    if (m.kind === 'ammo' && dwpAmmoLinked.get(m) === true) continue;
    issues.push({
      code: 'unallocated',
      message: `Unallocated Equipment:\n- ${m.displayName}`,
      entityLocation: m.parsed.entityLocation,
      mountLoc: 'NONE',
    });
  }

  // Per trooper, 0 being the whole squad: used slots.
  const troopers = Array.from(
    { length: input.squadSize + 1 },
    (): Record<ActiveMountLoc, number> => ({ BODY: 0, RA: 0, LA: 0, TU: 0 }),
  );
  let numSswms = 0;
  let numGloveMountedApWeapons = 0;
  let squadSupportWeapon: ResolvedBACriticalMount | null = null;

  for (const m of input.mounts) {
    if (
      m.kind === 'weapon' &&
      m.isTaserWeapon &&
      m.parsed.entityLocation === 0
    ) {
      issues.push({
        code: 'taser-squad',
        message:
          'BA Tasers should be mounted individually instead of as a squad weapon!',
        entityLocation: 0,
        mountLoc: m.parsed.mountLoc,
      });
    }
    if (
      m.kind === 'weapon' &&
      m.isNarcWeapon &&
      m.parsed.entityLocation === 0
    ) {
      issues.push({
        code: 'narc-squad',
        message:
          'BA NARC should be mounted individually instead of as a squad weapon!',
        entityLocation: 0,
        mountLoc: m.parsed.mountLoc,
      });
    }
    if (m.parsed.mountLoc === 'NONE') continue;
    const activeLoc = m.parsed.mountLoc;

    let critSize = m.isSpreadable ? 1 : m.criticalSlots;
    if (m.manipulatorInternalName !== null) critSize = 0;
    if (m.parsed.apmMounted && linkedBy.get(m)?.isApMount) critSize = 0;

    if (m.kind === 'weapon' && m.parsed.sswMounted) {
      numSswms++;
      squadSupportWeapon = m;
    }
    if (m.kind === 'weapon' && m.isValidBaOrInfantryWeapon === false) {
      issues.push({
        code: 'non-ba-weapon',
        message: `${m.displayName} is not a BattleArmor weapon!`,
        entityLocation: m.parsed.entityLocation,
        mountLoc: activeLoc,
      });
    }
    if (lacksApMount(m, linkedBy)) {
      issues.push({
        code: 'apm-link',
        message: `${m.displayName} is an infantry weapon but has no mount point!`,
        entityLocation: m.parsed.entityLocation,
        mountLoc: activeLoc,
      });
      continue;
    }
    if (m.kind === 'ammo') {
      const maxShots = m.isTubeArtilleryAmmo
        ? NUM_SHOTS_PER_CRIT_TA
        : NUM_SHOTS_PER_CRIT;
      const shots = m.parsed.shots ?? 0;
      if (shots > maxShots) {
        issues.push({
          code: 'ammo-shots',
          message: `${m.displayName} has ${shots} shots, but BattleArmor may only have at most ${maxShots} shots per slot.`,
          entityLocation: m.parsed.entityLocation,
          mountLoc: activeLoc,
        });
      }
    }
    if (m.parsed.dwpMounted && !linkedBy.get(m)?.isDwp) {
      issues.push({
        code: 'dwp-link',
        message: `Missing or incorrect link to a DWP for ${m.displayName}!`,
        entityLocation: m.parsed.entityLocation,
        mountLoc: activeLoc,
      });
    }

    const loc = m.parsed.entityLocation;
    if (loc > 0 && loc <= input.squadSize) {
      itemAt(troopers, loc)[activeLoc] += critSize;
    } else if (loc === 0) {
      for (const critsUsed of troopers) critsUsed[activeLoc] += critSize;
    }
    if (m.isArmoredGlove && linked.get(m)?.isInfantryWeapon) {
      numGloveMountedApWeapons++;
    }
  }

  if (numSswms > 1) {
    issues.push({
      code: 'sswm-limit',
      message: `Squad has ${numSswms} squad support weapon mounts, but only 1 is allowed!`,
    });
  }
  if (numSswms > 0 && input.isQuad) {
    issues.push({
      code: 'sswm-quad',
      message: 'Quad BattleArmor cannot use squad support weapon mounts!',
    });
  }
  if (numGloveMountedApWeapons > 1) {
    issues.push({
      code: 'glove-ap-limit',
      message: `BattleArmor with armored gloves may only mount 1 additional AP weapon, but ${numGloveMountedApWeapons} are mounted!`,
    });
  }
  if (squadSupportWeapon !== null) {
    for (const ammo of input.mounts) {
      if (ammo.kind !== 'ammo' || !ammo.parsed.sswMounted) continue;
      if (
        squadSupportWeapon.ammoPool === undefined ||
        ammo.ammoPool === undefined ||
        ammo.ammoPool !== squadSupportWeapon.ammoPool
      ) {
        issues.push({
          code: 'sswm-ammo',
          message: `${ammo.displayName} is squad support weapon mounted, but it is not a legal ammo type for the squad support weapon!`,
          entityLocation: ammo.parsed.entityLocation,
          mountLoc: ammo.parsed.mountLoc,
        });
      }
    }
  }

  const weaponLimits = battleArmorTrooperWeaponLimits({
    squadSize: input.squadSize,
    isQuad: input.isQuad,
    mounts: input.mounts,
    linkedBy,
  });
  for (const [t, critsUsed] of troopers.entries()) {
    const unitLabel =
      t === 0 ? (input.isClanChassis ? 'Point' : 'Squad') : `Trooper ${t}`;
    for (const loc of ACTIVE_MOUNT_LOCS) {
      const cap = capacities[loc];
      if (cap !== undefined && critsUsed[loc] > cap) {
        issues.push({
          code: 'slot-overflow',
          message: `${MOUNT_LOC_LABELS[loc]} of ${unitLabel} has ${critsUsed[loc]} used criticalSlots, but only has ${cap} available critical slots!`,
          entityLocation: t,
          mountLoc: loc,
        });
      }
      if (loc === 'TU') continue;
      const { antiMek, antiPersonnel } = itemAt(weaponLimits, t)[loc];
      if (antiMek.used > antiMek.max) {
        issues.push({
          code: 'am-weapon-limit',
          message: `${MOUNT_LOC_LABELS[loc]} of ${unitLabel} has ${antiMek.used} anti-mek weapons, but only ${antiMek.max} are allowed!`,
          entityLocation: t,
          mountLoc: loc,
        });
      }
      if (antiPersonnel.used > antiPersonnel.max) {
        issues.push({
          code: 'ap-weapon-limit',
          message: `${MOUNT_LOC_LABELS[loc]} of ${unitLabel} has ${antiPersonnel.used} anti-personnel weapons, but only ${antiPersonnel.max} are allowed!`,
          entityLocation: t,
          mountLoc: loc,
        });
      }
    }
  }

  collectDwpCarrierIssues(input.mounts, linked, input.weightClass, issues);
  collectManipulatorIssues(input.mounts, input.isQuad, issues);

  return {
    isValid: issues.length === 0,
    issues,
    errors: issues.map((issue) => issue.message),
    gaps: [
      ...input.initialGaps,
      ...(input.unresolved.length > 0
        ? [
            `Unresolved critical-slot metadata for ${plural(input.unresolved.length, 'equipment line')}`,
          ]
        : []),
    ],
    unresolved: [...input.unresolved],
    capacities,
  };
}
