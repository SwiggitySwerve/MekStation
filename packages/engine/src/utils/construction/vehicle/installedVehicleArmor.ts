/**
 * Single owner for validating installed armored vehicle locations and armor points.
 *
 * Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - `loaders/BLKTankFile.java:179-201,305-313` (int armor, `fullArmor[0] = 0` Body, patchwork `i = 1..locations-1`)
 * - `loaders/BLKVTOLFile.java:127-140,154-159`
 * - `loaders/BLKSupportTankFile.java:119-134`, `BLKSupportVTOLFile.java:119-132`,
 *   `BLKLargeSupportTankFile.java:122-137`
 * - `loaders/BLKFile.java:484-500` (`loadSVArmor` patchwork `i = 1..locations-1`)
 * - `units/Tank.java:122,1611` (`LOC_BODY = 0`, `ARMOR_NA`),
 *   `units/Entity.java:4607` (`initializeArmor(int, int)`)
 */

const RESERVED_LOCATION_KEYS = new Set([
  '__proto__',
  'constructor',
  'prototype',
]);

export interface InstalledVehicleArmorSource {
  readonly structureLocations?: readonly string[];
  readonly armorByLocation?: unknown;
}

export type InstalledVehicleArmorFailure =
  | { readonly kind: 'missing-map'; readonly reason: string }
  | { readonly kind: 'invalid-locations'; readonly reason: string }
  | { readonly kind: 'no-locations'; readonly reason: string }
  | {
      readonly kind: 'conflicting-location';
      readonly location: string;
      readonly reason: string;
    }
  | {
      readonly kind: 'missing-points';
      readonly location: string;
      readonly reason: string;
    }
  | {
      readonly kind: 'invalid-points';
      readonly location: string;
      readonly points: unknown;
      readonly reason: string;
    };

export type InstalledVehicleArmorResult =
  | {
      readonly ok: true;
      readonly installedLocations: readonly string[];
      readonly armorByLocation: Record<string, number>;
    }
  | ({ readonly ok: false } & InstalledVehicleArmorFailure);

function normalizeLocationKey(location: string): string {
  return location.trim().toLowerCase();
}

function isNonArmoredBody(location: string): boolean {
  return normalizeLocationKey(location) === 'body';
}

function isValidLocationKey(location: unknown): location is string {
  return (
    typeof location === 'string' &&
    location.length > 0 &&
    location.trim() === location &&
    !RESERVED_LOCATION_KEYS.has(location)
  );
}

/**
 * Resolve installed armored locations and own non-negative integer armor points.
 *
 * - Excludes non-armored `Body` (case-insensitive) from installed locations.
 * - Accepts legitimate sparse normalized data when `structureLocations` is omitted
 *   (`undefined`) by deriving locations from own enumerable keys of `armorByLocation`.
 * - Rejects missing/non-record/array `armorByLocation`, explicit empty or invalid
 *   `structureLocations`, Body-only layouts, duplicate or case/whitespace-colliding
 *   installed locations or own armor keys, inherited/missing properties, and
 *   fractional, negative, non-finite, or non-numeric armor points.
 */
export function resolveInstalledVehicleArmor(
  source: InstalledVehicleArmorSource,
): InstalledVehicleArmorResult {
  const rawMap = source.armorByLocation;
  if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) {
    return {
      ok: false,
      kind: 'missing-map',
      reason: 'missing armorByLocation',
    };
  }
  const sourceMap = rawMap as Readonly<Record<string, unknown>>;

  const ownKeys = Object.keys(sourceMap);
  const ownKeysSet = new Set(ownKeys);
  const ownKeysByNormalized = new Map<string, string[]>();
  for (const key of ownKeys) {
    const normalized = normalizeLocationKey(key);
    const group = ownKeysByNormalized.get(normalized);
    if (group) {
      group.push(key);
    } else {
      ownKeysByNormalized.set(normalized, [key]);
    }
  }

  let candidateLocations: readonly unknown[];
  if (source.structureLocations !== undefined) {
    if (!Array.isArray(source.structureLocations)) {
      return {
        ok: false,
        kind: 'invalid-locations',
        reason: 'invalid structureLocations: expected an array',
      };
    }
    candidateLocations = source.structureLocations;
  } else {
    candidateLocations = ownKeys;
  }

  const installedLocations: string[] = [];
  const seenNormalized = new Set<string>();
  for (let i = 0; i < candidateLocations.length; i++) {
    if (
      !(i in candidateLocations) ||
      !isValidLocationKey(candidateLocations[i])
    ) {
      return {
        ok: false,
        kind: 'invalid-locations',
        reason: `invalid installed armor location at index ${i}: ${String(candidateLocations[i])}`,
      };
    }
    const loc = candidateLocations[i] as string;
    if (isNonArmoredBody(loc)) continue;
    const normalized = normalizeLocationKey(loc);
    if (seenNormalized.has(normalized)) {
      return {
        ok: false,
        kind: 'conflicting-location',
        location: loc,
        reason: `conflicting duplicate installed armor location: ${loc}`,
      };
    }
    seenNormalized.add(normalized);
    installedLocations.push(loc);
  }

  if (installedLocations.length === 0) {
    return {
      ok: false,
      kind: 'no-locations',
      reason: 'no armored locations installed',
    };
  }

  const armorByLocation: Record<string, number> = {};
  for (const loc of installedLocations) {
    const matchingOwnKeys = ownKeysByNormalized.get(normalizeLocationKey(loc));
    if (matchingOwnKeys && matchingOwnKeys.length > 1) {
      return {
        ok: false,
        kind: 'conflicting-location',
        location: loc,
        reason: `conflicting armor entries for ${loc}: ${matchingOwnKeys.join(', ')}`,
      };
    }
    if (!ownKeysSet.has(loc)) {
      return {
        ok: false,
        kind: 'missing-points',
        location: loc,
        reason: `missing armor points at ${loc}`,
      };
    }
    const points = sourceMap[loc];
    if (
      typeof points !== 'number' ||
      !Number.isSafeInteger(points) ||
      points < 0
    ) {
      return {
        ok: false,
        kind: 'invalid-points',
        location: loc,
        points,
        reason: `invalid armor points at ${loc}: ${String(points)}`,
      };
    }
    armorByLocation[loc] = points === 0 ? 0 : points;
  }

  return { ok: true, installedLocations, armorByLocation };
}
