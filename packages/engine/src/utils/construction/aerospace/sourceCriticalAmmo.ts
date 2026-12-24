/**
 * Pinned `TestAero.correctCriticalSlots` ammunition munition rules and
 * weapon-to-ammo / Artemis FCS linking (`TestAero.java:681-727`;
 * `Entity.java:5400-5476`; `MekFileParser.java:424-450`; `AmmoType.java`).
 *
 * Reuses existing single owners (`getNativeAmmoBVGroup`,
 * `getMechDiagnosticAmmoBVGroup`, `nativeOneShotAmmoMounts`,
 * `isOneShotBVWeapon`, `isArtemisCompatibleBVWeapon`,
 * `linkMountedWeaponBVModifiers`, `resolveRegistryId`, `loadAmmunitionCatalog`,
 * `getAmmunitionEntry`). Never guesses unknown munition types.
 */

import { itemAt } from '@/utils/indexed';

import type { EquipmentCatalogEntry } from '../equipmentBV/types';

import {
  getMechDiagnosticAmmoBVGroup,
  getNativeAmmoBVGroup,
} from '../battleValueAmmo';
import { loadAmmunitionCatalog } from '../equipmentBV/catalogLoader';
import { nativeOneShotAmmoMounts } from '../equipmentBV/nativeOneShotAmmoMounts';
import {
  getAmmunitionEntry,
  type BVWeaponLinkType,
} from '../equipmentBV/resolution';
import { isOneShotBVWeapon } from '../equipmentBV/weaponHeat';
import {
  isArtemisCompatibleBVWeapon,
  linkMountedWeaponBVModifiers,
} from '../equipmentBV/weaponLinks';
import { resolveRegistryId } from '../equipmentBVCatalogData';

export type TestAeroAmmoIssueCode =
  | 'lbx-non-cluster'
  | 'artemis-illegal-munition'
  | 'illegal-special-munition';

export interface TestAeroAmmoIssue {
  readonly code: TestAeroAmmoIssueCode;
  readonly message: string;
  readonly arc: string;
  readonly weaponId: string;
  readonly ammoId: string;
}

export interface AeroCriticalWeaponMount {
  readonly arc: string;
  readonly equipmentId: string;
  readonly lookupToken: string;
  readonly name: string;
  readonly entry?: EquipmentCatalogEntry;
}

export interface AeroCriticalMiscMount {
  readonly arc: string;
  readonly equipmentId: string;
  readonly lookupToken: string;
}

export interface AeroCriticalAmmoMount {
  readonly equipmentId: string;
  readonly lookupToken: string;
  readonly name: string;
  readonly usable: boolean;
}

/**
 * Legacy non-registry catalog ammunition IDs whose munition type is not
 * `M_STANDARD` (audited across `public/data/equipment/official/ammunition/*.json`).
 * `java-registry.json` entries carry exact `"Java munitions: ..."` lines instead.
 */
const LEGACY_NON_STANDARD_MUNITIONS: Readonly<
  Record<string, readonly string[]>
> = {
  // Cluster (LB-X & Silver Bullet Gauss)
  'lb-10-x-cluster-ammo': ['M_CLUSTER'],
  'lb-20-x-cluster-ammo': ['M_CLUSTER'],
  'clan-lb-2-x-cluster': ['M_CLUSTER'],
  'clan-lb-5-x-cluster': ['M_CLUSTER'],
  'lb-2-x-cluster-ammo-thb': ['M_CLUSTER'],
  'lb-5-x-cluster-ammo-thb': ['M_CLUSTER'],
  'lb-20-x-cluster-ammo-thb': ['M_CLUSTER'],
  'silver-bullet-gauss': ['M_CLUSTER'],
  // Autocannon special munitions
  'ac-2-ap-ammo': ['M_ARMOR_PIERCING'],
  'ac-5-ap-ammo': ['M_ARMOR_PIERCING'],
  'ac-2-precision-ammo': ['M_PRECISION'],
  // LRM/SRM special munitions
  'lrm-fragmentation-ammo': ['M_FRAGMENTATION'],
  'lrm-thunder-ammo': ['M_THUNDER'],
  'lrm-swarm-ammo': ['M_SWARM'],
  'srm-inferno-ammo': ['M_INFERNO'],
  'srm-fragmentation-ammo': ['M_FRAGMENTATION'],
  'srm-tandem-charge-ammo': ['M_TANDEM_CHARGE'],
  // Narc / iNarc special pods
  'narc-explosivepods': ['M_EXPLOSIVE'],
  'inarc-ecm-pods': ['M_ECM'],
  'inarc-explosive-pods': ['M_EXPLOSIVE'],
  'inarc-haywire-pods': ['M_HAYWIRE'],
  'inarc-nemesis-pods': ['M_NEMESIS'],
  // iATM special munitions
  'clan-ammo-iatm-3-er': ['M_EXTENDED_RANGE'],
  'clan-ammo-iatm-6-er': ['M_EXTENDED_RANGE'],
  'clan-ammo-iatm-9-er': ['M_EXTENDED_RANGE'],
  'clan-ammo-iatm-12-er': ['M_EXTENDED_RANGE'],
  'clan-ammo-iatm-3-he': ['M_HIGH_EXPLOSIVE'],
  'clan-ammo-iatm-6-he': ['M_HIGH_EXPLOSIVE'],
  'clan-ammo-iatm-9-he': ['M_HIGH_EXPLOSIVE'],
  'clan-ammo-iatm-12-he': ['M_HIGH_EXPLOSIVE'],
  'clan-ammo-iatm-3-iiw': ['M_INFERNO_IV'],
  'clan-ammo-iatm-6-iiw': ['M_INFERNO_IV'],
  'clan-ammo-iatm-9-iiw': ['M_INFERNO_IV'],
  'clan-ammo-iatm-12-iiw': ['M_INFERNO_IV'],
  'clan-ammo-iatm-3-imp': ['M_MAGNETIC_PULSE'],
  'clan-ammo-iatm-6-imp': ['M_MAGNETIC_PULSE'],
  'clan-ammo-iatm-9-imp': ['M_MAGNETIC_PULSE'],
  'clan-ammo-iatm-12-imp': ['M_MAGNETIC_PULSE'],
};

/** `TestAero.java:689-691`: weapon AmmoTypeEnums permitted special munitions. */
const SPECIAL_MUNITION_EXEMPT_TYPES: ReadonlySet<string> = new Set([
  'MML',
  'ATM',
  'NARC',
]);

function resolveAmmoCatalogRecord(
  mount: Pick<AeroCriticalAmmoMount, 'equipmentId' | 'lookupToken'>,
): EquipmentCatalogEntry | undefined {
  const catalog = loadAmmunitionCatalog();
  const registryId = resolveRegistryId(mount.lookupToken);
  if (registryId) {
    const registryEntry = catalog.get(registryId);
    if (registryEntry) return registryEntry;
  }
  return (
    getAmmunitionEntry(mount.lookupToken) ?? catalog.get(mount.equipmentId)
  );
}

function parseRegistrySpecialValue(
  entry: EquipmentCatalogEntry | undefined,
  prefix: string,
): string | undefined {
  const line = entry?.special?.find((s) => s.startsWith(prefix));
  return line ? line.slice(prefix.length).trim() : undefined;
}

/**
 * Derive exact `AMMO_TYPE:RACK_SIZE` group for weapon/ammo matching
 * (`Entity.java:5456-5457`), preferring pinned `java-registry.json` metadata
 * and delegating to `battleValueAmmo.ts` owners.
 */
export function resolveAeroAmmoGroup(
  equipmentId: string,
  lookupToken: string,
  entry?: EquipmentCatalogEntry,
): string | undefined {
  const registryPair = parseRegistrySpecialValue(
    entry,
    'Java ammoType:rackSize ',
  );
  if (registryPair) return registryPair;
  return (
    getNativeAmmoBVGroup(equipmentId) ??
    getNativeAmmoBVGroup(lookupToken) ??
    getMechDiagnosticAmmoBVGroup(equipmentId)
  );
}

/**
 * Resolve exact MegaMek `AmmoType.Munitions` set from local catalog facts.
 * Returns `undefined` when no authoritative local fact identifies the munition.
 */
function resolveAeroAmmoMunitions(
  mount: Pick<AeroCriticalAmmoMount, 'equipmentId' | 'lookupToken'>,
): ReadonlySet<string> | undefined {
  const entry = resolveAmmoCatalogRecord(mount);
  const javaMunitions = parseRegistrySpecialValue(entry, 'Java munitions:');
  if (javaMunitions) {
    const parsed = javaMunitions
      .split(/[,\s]+/)
      .map((token) => token.trim())
      .filter(Boolean);
    if (parsed.length > 0) return new Set(parsed);
  }

  // Guard against `ammunitionAliasKey` stripping MegaMek's MunitionMutator suffixes
  // (`AmmoType.java:436,498,591,606,673,1012,1027`).
  if (/artemis\s*v[-\s]*capable\b/i.test(mount.lookupToken)) {
    return new Set(['M_ARTEMIS_V_CAPABLE']);
  }
  if (/artemis(?:[-\s]*iv)?[-\s]*capable\b/i.test(mount.lookupToken)) {
    return new Set(['M_ARTEMIS_CAPABLE']);
  }
  if (/narc[-\s]*capable\b/i.test(mount.lookupToken)) {
    return new Set(['M_NARC_CAPABLE']);
  }

  const knownSpecial =
    LEGACY_NON_STANDARD_MUNITIONS[entry?.id ?? ''] ??
    LEGACY_NON_STANDARD_MUNITIONS[mount.equipmentId];
  if (knownSpecial) {
    return new Set(knownSpecial);
  }

  if (entry) {
    return new Set(['M_STANDARD']);
  }
  return undefined;
}

function isOneShotAeroWeapon(
  weapon: Pick<
    AeroCriticalWeaponMount,
    'equipmentId' | 'lookupToken' | 'name' | 'entry'
  >,
): boolean {
  if (Object.hasOwn(nativeOneShotAmmoMounts, weapon.equipmentId)) {
    return true;
  }
  return [
    weapon.equipmentId,
    weapon.lookupToken,
    weapon.name,
    ...(weapon.entry?.special ?? []),
  ].some(isOneShotBVWeapon);
}

/**
 * Evaluate `TestAero.correctCriticalSlots` ammunition munition checks
 * (`TestAero.java:681-727`) using MegaMek's exact first-compatible-bin load
 * order (`Entity.java:5400-5476`) and same-location Artemis linking
 * (`MekFileParser.java:424-450`).
 */
export function evaluateTestAeroAmmoRules(input: {
  readonly weapons: readonly AeroCriticalWeaponMount[];
  readonly miscMounts: readonly AeroCriticalMiscMount[];
  readonly ammoMounts: readonly AeroCriticalAmmoMount[];
}): {
  readonly issues: readonly TestAeroAmmoIssue[];
  readonly gaps: readonly string[];
} {
  const issues: TestAeroAmmoIssue[] = [];
  const gaps: string[] = [];

  // Replicate MekFileParser.java:424-450 same-location Artemis IV/V/Proto linking.
  const linkableWeapons: Array<{
    readonly source: AeroCriticalWeaponMount;
    readonly id: string;
    readonly location: string;
    readonly compatible: boolean;
    artemisType?: BVWeaponLinkType;
    apolloLinked?: boolean;
  }> = input.weapons.map((w) => ({
    source: w,
    id: w.equipmentId,
    location: w.arc,
    compatible: isArtemisCompatibleBVWeapon(w.equipmentId),
  }));

  linkMountedWeaponBVModifiers(
    linkableWeapons,
    input.miscMounts.map((m) => ({ id: m.equipmentId, location: m.arc })),
  );

  // Build ordered list of usable ammo bins with exact ammoType:rackSize group.
  const usableAmmo: Array<{
    readonly mount: AeroCriticalAmmoMount;
    readonly group: string;
    readonly entry?: EquipmentCatalogEntry;
  }> = [];
  for (const ammo of input.ammoMounts) {
    if (!ammo.usable) continue;
    const entry = resolveAmmoCatalogRecord(ammo);
    const group = resolveAeroAmmoGroup(
      entry?.id ?? ammo.equipmentId,
      ammo.lookupToken,
      entry,
    );
    if (!group) continue;
    usableAmmo.push({ mount: ammo, group, entry });
  }

  for (const weaponRecord of linkableWeapons) {
    const weapon = weaponRecord.source;
    // Entity.java:5455: one-shot weapons use auto-created standard ammo, not external bins.
    if (isOneShotAeroWeapon(weapon)) continue;

    const weaponGroup = resolveAeroAmmoGroup(
      weapon.equipmentId,
      weapon.lookupToken,
      weapon.entry,
    );
    if (!weaponGroup) continue;

    // Entity.java:5411-5417: link to first usable compatible ammo bin in load order.
    const linked = usableAmmo.find((a) => a.group === weaponGroup);
    if (!linked) continue;

    const ammoTypeName = itemAt(weaponGroup.split(':'), 0);
    if (SPECIAL_MUNITION_EXEMPT_TYPES.has(ammoTypeName)) continue;

    const munitions = resolveAeroAmmoMunitions(linked.mount);
    if (!munitions) {
      gaps.push(
        `Unable to determine munition type for "${linked.mount.lookupToken}" linked to "${weapon.lookupToken}"`,
      );
      continue;
    }

    // TestAero.java:696-699: F_ARTEMIS | F_ARTEMIS_PROTO | F_ARTEMIS_V only (not Apollo/RISC).
    const hasArtemisFCS =
      weaponRecord.artemisType === 'iv' ||
      weaponRecord.artemisType === 'v' ||
      weaponRecord.artemisType === 'proto';
    const weaponLabel = weapon.lookupToken;
    const ammoLabel = linked.mount.lookupToken;

    // TestAero.java:702-707: LB-X must use cluster munitions.
    if (ammoTypeName === 'AC_LBX' && !munitions.has('M_CLUSTER')) {
      issues.push({
        code: 'lbx-non-cluster',
        message: `Aerospace must use cluster munitions!${weaponLabel} is using ${ammoLabel}`,
        arc: weapon.arc,
        weaponId: weapon.equipmentId,
        ammoId: linked.mount.equipmentId,
      });
    }

    // TestAero.java:709-716: Artemis-linked launchers allow only Standard, Artemis IV, or Artemis V ammo.
    if (
      hasArtemisFCS &&
      !munitions.has('M_STANDARD') &&
      !munitions.has('M_ARTEMIS_CAPABLE') &&
      !munitions.has('M_ARTEMIS_V_CAPABLE')
    ) {
      issues.push({
        code: 'artemis-illegal-munition',
        message: `Aero using illegal special missile type!${weaponLabel} is using ${ammoLabel}`,
        arc: weapon.arc,
        weaponId: weapon.equipmentId,
        ammoId: linked.mount.equipmentId,
      });
    }

    // TestAero.java:717-724: Non-Artemis, non-LBX, non-SBGAUSS must use M_STANDARD.
    if (
      !munitions.has('M_STANDARD') &&
      !hasArtemisFCS &&
      ammoTypeName !== 'AC_LBX' &&
      ammoTypeName !== 'SBGAUSS'
    ) {
      issues.push({
        code: 'illegal-special-munition',
        message: `Aerospace may not use special munitions! ${weaponLabel} is using ${ammoLabel}`,
        arc: weapon.arc,
        weaponId: weapon.equipmentId,
        ammoId: linked.mount.equipmentId,
      });
    }
  }

  return { issues, gaps };
}
