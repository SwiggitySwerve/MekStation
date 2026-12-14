/**
 * Pinned Battle Armor dedicated-carrier linking (APM, Armored Glove, DWP, DWP ammo)
 * and manipulator validation (`BLKBattleArmorFile.java:211,278-290`,
 * `MekFileParser.java:355-358,395-424,670-694`, `TestBattleArmor.java:968-1030,1412-1441`,
 * pin `48fcb2f64`).
 */

import {
  PAIR_MOUNTED_MANIPULATORS,
  type ResolvedBACriticalMount,
} from './sourceCriticalCatalog';
import {
  resolveBattleArmorDwpAmmoLinks,
  type BAMountLoc,
  type ResolvedBAMount,
} from './sourceEquipment';

export type BattleArmorCriticalRuleCode =
  | 'unallocated'
  | 'taser-squad'
  | 'narc-squad'
  | 'non-ba-weapon'
  | 'apm-link'
  | 'glove-ap-limit'
  | 'ammo-shots'
  | 'dwp-link'
  | 'dwp-carrier'
  | 'sswm-limit'
  | 'sswm-quad'
  | 'sswm-ammo'
  | 'slot-overflow'
  | 'am-weapon-limit'
  | 'ap-weapon-limit'
  | 'manipulator-location'
  | 'manipulator-unallocated'
  | 'manipulator-quad'
  | 'manipulator-duplicate'
  | 'manipulator-pair'
  | 'manipulator-bamea';

export interface BattleArmorCriticalIssue {
  readonly code: BattleArmorCriticalRuleCode;
  readonly message: string;
  readonly entityLocation?: number;
  readonly mountLoc?: BAMountLoc;
}

export type ActiveMountLoc = Exclude<BAMountLoc, 'NONE'>;

export const ACTIVE_MOUNT_LOCS: readonly ActiveMountLoc[] = [
  'BODY',
  'RA',
  'LA',
  'TU',
];

export const MOUNT_LOC_LABELS: Readonly<Record<ActiveMountLoc, string>> = {
  BODY: 'Body',
  RA: 'Right Arm',
  LA: 'Left Arm',
  TU: 'Turret',
};

export interface BACarrierLinks {
  readonly linked: Map<ResolvedBACriticalMount, ResolvedBACriticalMount>;
  readonly linkedBy: Map<ResolvedBACriticalMount, ResolvedBACriticalMount>;
  readonly dwpAmmoLinked: Map<ResolvedBACriticalMount, boolean>;
}

/** Reproduce `BLKBattleArmorFile.java:211,278-290` + `MekFileParser.java:355-424,670-694`. */
export function buildBattleArmorCarrierLinks(
  mounts: readonly ResolvedBACriticalMount[],
  squadSize: number,
): BACarrierLinks {
  const linked = new Map<ResolvedBACriticalMount, ResolvedBACriticalMount>();
  const linkedBy = new Map<ResolvedBACriticalMount, ResolvedBACriticalMount>();
  const linkPair = (
    carrier: ResolvedBACriticalMount,
    child: ResolvedBACriticalMount,
  ) => {
    linked.set(carrier, child);
    linkedBy.set(child, carrier);
  };

  for (let loc = 0; loc <= squadSize; loc++) {
    let lastApm: ResolvedBACriticalMount | null = null;
    for (const mount of mounts) {
      if (mount.parsed.entityLocation !== loc) continue;
      if (mount.isApMount || mount.isArmoredGlove) lastApm = mount;
      else if (mount.parsed.apmMounted && lastApm !== null) {
        linkPair(lastApm, mount);
        lastApm = null;
      }
    }
  }

  const weapons = mounts.filter((m) => m.kind === 'weapon');
  for (const mount of mounts) {
    if (mount.kind !== 'misc' || linked.has(mount)) continue;
    if (mount.isDwp) {
      const target = weapons.find(
        (w) =>
          w.parsed.dwpMounted &&
          !linkedBy.has(w) &&
          w.parsed.entityLocation === mount.parsed.entityLocation,
      );
      if (target) linkPair(mount, target);
    } else if (mount.isApMount) {
      const target = weapons.find(
        (w) =>
          w.parsed.apmMounted &&
          !linkedBy.has(w) &&
          w.parsed.entityLocation === mount.parsed.entityLocation,
      );
      if (target) linkPair(mount, target);
    }
  }

  const massMounts: ResolvedBAMount[] = [];
  const mountByMass = new Map<ResolvedBAMount, ResolvedBACriticalMount>();
  for (const mount of mounts) {
    if (mount.massMount) {
      massMounts.push(mount.massMount);
      mountByMass.set(mount.massMount, mount);
    }
  }
  const dwpAmmoLinked = new Map<ResolvedBACriticalMount, boolean>();
  for (const [massMount, isLinked] of resolveBattleArmorDwpAmmoLinks(
    massMounts,
  ).entries()) {
    const critMount = mountByMass.get(massMount);
    if (critMount) dwpAmmoLinked.set(critMount, isLinked);
  }
  return { linked, linkedBy, dwpAmmoLinked };
}

/** `TestBattleArmor.java:1412-1414,1436-1441` DWP carrier legality. */
export function collectDwpCarrierIssues(
  mounts: readonly ResolvedBACriticalMount[],
  linked: ReadonlyMap<ResolvedBACriticalMount, ResolvedBACriticalMount>,
  weightClass: number,
  issues: BattleArmorCriticalIssue[],
): void {
  let hasAnyDwp = false;
  for (const m of mounts) {
    if (!m.isDwp) continue;
    hasAnyDwp = true;
    if (!linked.has(m)) {
      issues.push({
        code: 'dwp-carrier',
        message: 'Detachable Weapon Packs must mount a weapon!',
        entityLocation: m.parsed.entityLocation,
        mountLoc: m.parsed.mountLoc,
      });
    }
  }
  if (hasAnyDwp && (weightClass === 0 || weightClass === 1)) {
    issues.push({
      code: 'dwp-carrier',
      message: 'Cannot mount detachable weapon packs on light BattleArmor',
    });
  }
}

/** `TestBattleArmor.correctManipulators` (`TestBattleArmor.java:968-1030`). */
export function collectManipulatorIssues(
  mounts: readonly ResolvedBACriticalMount[],
  isQuad: boolean,
  issues: BattleArmorCriticalIssue[],
): void {
  let numLa = 0;
  let numRa = 0;
  let laType: string | null = null;
  let raType: string | null = null;

  for (const m of mounts) {
    if (m.manipulatorInternalName === null) continue;
    const loc = m.parsed.mountLoc;
    if (loc === 'LA') {
      numLa++;
      laType = m.manipulatorInternalName;
    } else if (loc === 'RA') {
      numRa++;
      raType = m.manipulatorInternalName;
    } else if (loc !== 'NONE') {
      issues.push({
        code: 'manipulator-location',
        message: `${m.displayName} mounted in ${MOUNT_LOC_LABELS[loc]}, but manipulators must be mounted in arms!`,
        entityLocation: m.parsed.entityLocation,
        mountLoc: loc,
      });
    } else {
      issues.push({
        code: 'manipulator-unallocated',
        message: `${m.displayName} not allocated!`,
        entityLocation: m.parsed.entityLocation,
        mountLoc: 'NONE',
      });
    }
    if (isQuad) {
      issues.push({
        code: 'manipulator-quad',
        message: 'Quad BattleArmor cannot use manipulators',
        entityLocation: m.parsed.entityLocation,
        mountLoc: loc,
      });
    }
  }

  if (numLa > 1) {
    issues.push({
      code: 'manipulator-duplicate',
      message: 'Found more than 1 manipulator in the left arm!',
      mountLoc: 'LA',
    });
  }
  if (numRa > 1) {
    issues.push({
      code: 'manipulator-duplicate',
      message: 'Found more than 1 manipulator in the right arm!',
      mountLoc: 'RA',
    });
  }
  const laPair = laType !== null && PAIR_MOUNTED_MANIPULATORS.has(laType);
  const raPair = raType !== null && PAIR_MOUNTED_MANIPULATORS.has(raType);
  if ((laPair || raPair) && laType !== raType) {
    issues.push({
      code: 'manipulator-pair',
      message: 'Mismatch of pair-mounted manipulators!',
    });
  }
  if (laPair || raPair) {
    const laBamea = mounts.some(
      (m) => m.isModularEquipmentAdaptor && m.parsed.mountLoc === 'LA',
    );
    const raBamea = mounts.some(
      (m) => m.isModularEquipmentAdaptor && m.parsed.mountLoc === 'RA',
    );
    if (laBamea !== raBamea) {
      issues.push({
        code: 'manipulator-bamea',
        message:
          'Cannot combine a single Modular Equipment Adaptor with a pair-mounted manipulator!',
      });
    }
  }
}
