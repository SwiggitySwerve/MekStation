import { atTonnageBoundary } from '@/utils/physical/tonnage';

/** Raw unrounded K/F drive mass before whole-ton ceiling (Jumpship.java:89-98,849-855, 48fcb2f64). */
function rawCapitalDriveWeight(
  tonnage: number,
  core: number,
  jumpRange = 30,
): number {
  const factor =
    core === 4 ? 0.05 + 0.03 * jumpRange : [0.95, 0.4525, 0.5, 0][core];
  return tonnage * (factor ?? 0);
}

function ceilWholeTon(weight: number): number {
  if (!Number.isFinite(weight)) return Number.NaN;
  const nearest = Math.round(weight);
  const result = Math.ceil(
    atTonnageBoundary(weight, nearest) ? nearest : weight,
  );
  return result === 0 ? 0 : result;
}

/**
 * Local K/F drive core mass in tons, guarding exact whole-ton boundaries with
 * `atTonnageBoundary` so binary64 noise in primitive `0.05 + 0.03 * jumpRange`
 * does not add a phantom +1 t while preserving any real positive excess.
 * MegaMek 48fcb2f64: Jumpship.java:89-98,849-855; TestAdvancedAerospace.java:402-404.
 */
export function capitalDriveWeight(
  tonnage: number,
  core: number,
  jumpRange = 30,
): number {
  return ceilWholeTon(rawCapitalDriveWeight(tonnage, core, jumpRange));
}

/**
 * Diagnostic counterpart for direct comparison with pinned MegaMek's raw
 * `Math.ceil(getWeight() * pct)` (Jumpship.java:849-855, 48fcb2f64), including
 * binary64 artifacts such as `50000 * (0.05 + 0.03 * 3) -> 7001`.
 */
export function verifierCapitalDriveWeight(
  tonnage: number,
  core: number,
  jumpRange = 30,
): number {
  return Math.ceil(rawCapitalDriveWeight(tonnage, core, jumpRange));
}

export function capitalStructure(
  shipType: string,
  tonnage: number,
  core: number,
  jumpRange: number,
  hasSail: boolean,
): { kf?: number; sail?: number } {
  if (shipType === 'DropShip') return {};
  const warship = shipType === 'WarShip';
  return {
    ...(shipType === 'Space Station' || core === 3
      ? {}
      : {
          kf: Math.ceil(
            (warship ? 2 : 1.2) +
              capitalDriveWeight(tonnage, core, jumpRange) /
                (warship ? 25000 : 60000),
          ),
        }),
    ...(hasSail
      ? { sail: 1 + Math.ceil((30 + tonnage / (warship ? 20000 : 7500)) / 20) }
      : {}),
  };
}

// ============================================================================
// Pinned MegaMek Capital Drive, Sail, LF Battery, and Grav-Deck Mass (48fcb2f64)
// ============================================================================

export interface ICapitalSailWeightInput {
  readonly family: 'jumpShip' | 'warShip' | 'spaceStation';
  readonly tonnage: number;
  readonly hasSail: boolean;
  readonly primitive: boolean;
  readonly originalBuildYear: number;
}

export interface ILegacyGravDeckCounts {
  readonly standard?: number;
  readonly large?: number;
  readonly huge?: number;
}

/**
 * Lithium-fusion battery mass (1% of vessel tonnage when installed).
 * MegaMek 48fcb2f64: TestAdvancedAerospace.java:522-527.
 */
export function capitalLFBatteryWeight(
  tonnage: number,
  hasLF: boolean,
): number {
  return hasLF ? tonnage * 0.01 : 0;
}

/**
 * Energy collection sail mass for JumpShips, WarShips, and Space Stations.
 * MegaMek 48fcb2f64: TestAdvancedAerospace.java:412-432.
 */
export function capitalSailWeight(input: ICapitalSailWeightInput): number {
  if (!input.hasSail) return 0;
  if (input.primitive) {
    if (input.originalBuildYear < 2230) {
      return Math.ceil(input.tonnage / 2000) + 300;
    }
    if (input.originalBuildYear < 2260) {
      return Math.ceil(input.tonnage / 4000) + 150;
    }
    if (input.originalBuildYear < 2300) {
      return Math.ceil(input.tonnage / 8000) + 75;
    }
    return Math.ceil(input.tonnage / 20000) + 30;
  }
  if (input.family === 'warShip') {
    return Math.ceil(input.tonnage / 20000) + 30;
  }
  // Space stations with energy collection sail use the JumpShip formula.
  return Math.ceil(input.tonnage / 7500) + 30;
}

/**
 * Combined gravity deck mass from `<grav_decks>` diameters and legacy count tags.
 * MegaMek 48fcb2f64: TestAdvancedAerospace.java:478-480;
 * Jumpship.java:85-87,438-496 (standard < 100m = 50t, large 100..250m = 100t,
 * huge > 250m = 500t); BLKJumpshipFile.java:178-195; BLKWarshipFile.java:194-211;
 * BLKSpaceStationFile.java:173-190.
 */
export function capitalGravDeckWeight(
  diameters: readonly number[],
  legacyCounts?: ILegacyGravDeckCounts,
): number {
  let standard = legacyCounts?.standard ?? 0;
  let large = legacyCounts?.large ?? 0;
  let huge = legacyCounts?.huge ?? 0;
  for (const diameter of diameters) {
    if (!Number.isFinite(diameter)) continue;
    if (diameter < 100) {
      standard++;
    } else if (diameter <= 250) {
      large++;
    } else {
      huge++;
    }
  }
  return standard * 50 + large * 100 + huge * 500;
}
