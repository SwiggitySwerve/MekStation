/**
 * Single-owner vehicle portable-contract projection helpers shared by library
 * serialization, vehicle loading, and editor source-rule projection.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json`
 * `goalPins.megamek` `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `megamek/src/megamek/common/equipment/Engine.java:904-938,1016-1101,1332-1334`
 * - `megamek/src/megamek/common/loaders/BLKFile.java:274-300,911-916`
 * - `megamek/src/megamek/common/loaders/BLKTankFile.java:143-151,169-173`
 * - `megamek/src/megamek/common/equipment/EquipmentType.java:139,141,144`
 * - `megamek/src/megamek/common/equipment/MiscType.java:4709-4716,4774-4782`
 */

import type { IVehicleMountedEquipment } from '@/types/unit/VehicleInterfaces';
import type { VehicleSourceIdentity } from '@/types/unit/VehicleSerialization';

import {
  EngineType,
  type VehicleEngineType,
} from '@/types/construction/EngineType';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
import { isAmmunitionEquipmentId } from '@/utils/construction/equipmentBV/catalogLoader';

import { getVehicleSourceIdentity } from './equipmentMounts';
import { VehicleStructureType } from './structure';

/**
 * Whether a vehicle's installed engine carries MegaMek's `Engine.CLAN_ENGINE`
 * tech base (`Engine.java:1016-1101,1332-1334`; `BLKFile.java:911-916`;
 * `BLKTankFile.java:143-151`).
 *
 * Only XL and XXL engines have distinct Clan TechAdvancement tables
 * (`CLAN_XL_TA`, `CLAN_XXL_TA`). Fusion, ICE, Fuel Cell, Fission, Light,
 * Compact, Steam, Battery, and None all report `isClan() === false` even on
 * Clan chassis (matching `<clan_engine>false</clan_engine>` in `mm-data`).
 */
export function isVehicleClanEngine(state: {
  readonly engineType: VehicleEngineType;
  readonly techBase: TechBase;
  readonly techBaseMode?: TechBaseMode;
}): boolean {
  if (state.engineType === EngineType.XL_CLAN) return true;
  if (state.engineType === EngineType.XXL) {
    return (
      state.techBaseMode !== TechBaseMode.MIXED &&
      state.techBase === TechBase.CLAN
    );
  }
  return false;
}

/**
 * EquipmentType.java:139,141,144: encode non-standard vehicle structure types
 * to BLK `internal_type` codes; standard structure remains sparse/omitted.
 */
export function projectVehicleInternalType(
  structureType: VehicleStructureType,
): { readonly internalType?: 2 | 5 } {
  if (structureType === VehicleStructureType.ENDO_STEEL) {
    return { internalType: 2 };
  }
  if (structureType === VehicleStructureType.COMPOSITE) {
    return { internalType: 5 };
  }
  return {};
}

/** BLKTankFile.java:169-173: decode explicit BLK `internal_type` codes. */
export function mapVehicleInternalType(
  internalType: number | undefined,
): VehicleStructureType {
  if (internalType === 2) return VehicleStructureType.ENDO_STEEL;
  if (internalType === 5) return VehicleStructureType.COMPOSITE;
  return VehicleStructureType.STANDARD;
}

/**
 * Split a vehicle mount token into the base identity + `:omni` decorator +
 * trailing amount/qualifier suffix (`:size:...`, `:shots...`, or `:<digits>`).
 * Matches `BLKFile.java:274-300` and `getVehicleMountFlags`.
 */
function splitVehicleMountToken(token: string): {
  base: string;
  omni: string;
  tail: string;
} {
  const qualifierMatch = /(:size:.*|:shots.*|:\d+)$/i.exec(token);
  const tail = qualifierMatch ? qualifierMatch[0] : '';
  const head = qualifierMatch ? token.slice(0, qualifierMatch.index) : token;
  const omniMatch = /:omni$/i.exec(head);
  const omni = omniMatch ? omniMatch[0] : '';
  const base = omniMatch ? head.slice(0, omniMatch.index) : head;
  return { base, omni, tail };
}

/**
 * Reconcile a preserved source token with live mount flags so clearing a flag
 * in the editor never leaks a stale `:omni`, `(R)`/`r-`, `(ST)`/`-st`, or
 * `(PT)`/`-pt` token into the portable contract.
 */
function syncSourceTokenWithMountFlags(
  sourceId: string,
  mount: Pick<
    IVehicleMountedEquipment,
    | 'isOmniPodMounted'
    | 'isRearMounted'
    | 'isSponsonMounted'
    | 'isPintleTurretMounted'
  >,
): string {
  const { base: initialBase, omni, tail } = splitVehicleMountToken(sourceId);
  let base = initialBase.trim();
  if (!mount.isPintleTurretMounted) {
    base = base.replace(/\s*\(pt\)$|-pt$/i, '').trim();
  }
  if (!mount.isSponsonMounted) {
    base = base.replace(/\s*\(st\)$|-st$/i, '').trim();
  }
  if (!mount.isRearMounted) {
    const strippedRear = base.replace(/^\(r\)\s*|^r-/i, '').trim();
    if (strippedRear.length > 0) base = strippedRear;
  }
  const keptOmni = mount.isOmniPodMounted === false ? '' : omni;
  return `${base}${keptOmni}${tail}`;
}

/**
 * Portable top-level `equipment[].id` for a vehicle mount.
 * Preserves canonical source facts (`clcase:omni`, `:size:n`, `:shotsN#`,
 * colliding ammo IDs, BV-sensitive native IDs) while the resolved mount is
 * unchanged, and drops stale mount-flag tokens when cleared by an edit.
 */
export function projectVehicleEquipmentId(
  mount: Pick<
    IVehicleMountedEquipment,
    | 'equipmentId'
    | 'sourceIdentity'
    | 'isOmniPodMounted'
    | 'isRearMounted'
    | 'isSponsonMounted'
    | 'isPintleTurretMounted'
  >,
): string {
  const source = getVehicleSourceIdentity(mount);
  if (!source) return mount.equipmentId;
  return syncSourceTokenWithMountFlags(source.sourceId, mount);
}

/**
 * Synchronized `vehicleEditor.mounts[].sourceIdentity` matching the projected
 * top-level `equipment[].id`, expiring when flag edits reduce the source token
 * to the canonical `equipmentId`.
 */
export function projectVehicleEditorSourceIdentity(
  mount: Pick<
    IVehicleMountedEquipment,
    | 'equipmentId'
    | 'sourceIdentity'
    | 'isOmniPodMounted'
    | 'isRearMounted'
    | 'isSponsonMounted'
    | 'isPintleTurretMounted'
  >,
): Readonly<VehicleSourceIdentity> | undefined {
  const source = getVehicleSourceIdentity(mount);
  if (!source) return undefined;
  const projectedId = syncSourceTokenWithMountFlags(source.sourceId, mount);
  return projectedId === mount.equipmentId
    ? undefined
    : { sourceId: projectedId, resolvedId: mount.equipmentId };
}

/**
 * Portable top-level `equipment[].name` carrying BLK `(ST)` / `(PT)` mount
 * qualifiers (`BLKFile.java:293-300`) before any `:OMNI`/`:SIZE:`/`:SHOTS`
 * suffix so raw contract consumers without `vehicleEditor` recover sponson and
 * pintle mechanism mass via `getVehicleMountFlags`.
 */
export function projectVehicleEquipmentName(
  mount: Pick<
    IVehicleMountedEquipment,
    'name' | 'isSponsonMounted' | 'isPintleTurretMounted'
  >,
): string {
  const { base: initialBase, omni, tail } = splitVehicleMountToken(mount.name);
  let base = initialBase.trim();
  if (!mount.isPintleTurretMounted) {
    base = base.replace(/\s*\(pt\)$/i, '').trim();
  }
  if (!mount.isSponsonMounted) {
    base = base.replace(/\s*\(st\)$/i, '').trim();
  }
  if (mount.isSponsonMounted && !/\(st\)$|-st$/i.test(base)) {
    base = `${base}(ST)`;
  }
  if (mount.isPintleTurretMounted && !/\(pt\)$|-pt$/i.test(base)) {
    base = `${base}(PT)`;
  }
  return `${base}${omni}${tail}`;
}

/**
 * Sparse `isAmmo` category marker matching the BattleMech serializer contract:
 * emitted only when the mount's ammunition kind differs from what the written
 * `id` alone signals (for example editor-added colliding `mrm-40` ammo).
 */
export function projectVehicleEquipmentIsAmmo(
  mount: Pick<IVehicleMountedEquipment, 'isAmmo'>,
  writtenId: string,
): { readonly isAmmo?: boolean } {
  const isAmmo = mount.isAmmo === true;
  return isAmmo !== isAmmunitionEquipmentId(writtenId) ? { isAmmo } : {};
}

/**
 * Canonical `equipmentId` when reopening a saved vehicle document with
 * `vehicleEditor`: accepts both present-day portable saves (top-level `id`
 * equals `sourceIdentity.sourceId`) and historical saves (top-level `id`
 * equals `sourceIdentity.resolvedId`).
 */
export function resolveSavedVehicleEquipmentId(
  contractId: string | undefined,
  savedMount:
    | { readonly sourceIdentity?: Readonly<VehicleSourceIdentity> }
    | undefined,
  fallbackId: string,
): string {
  const source = savedMount?.sourceIdentity;
  if (
    source &&
    (contractId === source.sourceId || contractId === source.resolvedId)
  ) {
    return source.resolvedId;
  }
  return contractId ?? fallbackId;
}
