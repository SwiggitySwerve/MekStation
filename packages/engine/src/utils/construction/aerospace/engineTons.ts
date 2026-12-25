import {
  EngineType,
  isFusionEngineType,
  getEngineDefinition,
} from '@/types/construction/EngineType';
import { ceilToHalfTon, roundToHalfTon } from '@/utils/physical/weightUtils';

import {
  calculateEngineWeight,
  validateEngineRating,
} from '../engineCalculations';
import { computeAerospaceEngineRating } from './engineRating';
import {
  dropshipEngineMultiplier,
  primitiveCapitalEngineMultiplier,
  smallCraftEngineMultiplier,
} from './sourceControls';

export type AerospaceEngineTonsInput =
  | {
      readonly family: 'aerospaceFighter';
      readonly tonnage: number;
      readonly safeThrust: number;
      readonly engineType: EngineType | null;
      readonly primitiveCockpit: boolean;
    }
  | {
      readonly family: 'conventionalFighter';
      readonly tonnage: number;
      readonly safeThrust: number;
      readonly engineType: EngineType | null;
    }
  | {
      readonly family: 'smallCraft' | 'dropShip';
      readonly tonnage: number;
      readonly safeThrust: number;
      readonly clan: boolean;
      readonly originalBuildYear: number;
    }
  | {
      readonly family: 'jumpShip' | 'warShip' | 'spaceStation';
      readonly tonnage: number;
      readonly safeThrust: number;
      readonly primitive: boolean;
      readonly originalBuildYear: number;
    }
  | { readonly family: 'fixedWingSupport' };

/**
 * Installed engine mass in tons; unsupported inputs have no mass estimate.
 * MegaMek 48fcb2f64: TestAero.java:369-387,510-519;
 * BLKAeroSpaceFighterFile.java:133-145; BLKConvFighterFile.java:118-122;
 * TestSmallCraft.java:198-209,236-252,272-288,373-379;
 * TestAdvancedAerospace.java:233-262,391-393; Jumpship.java:1217-1219;
 * Engine.java:67-81,409-438.
 */
export function aerospaceEngineTons(
  input: AerospaceEngineTonsInput,
): number | undefined {
  if (input.family === 'fixedWingSupport') return undefined;
  const { tonnage, safeThrust } = input;
  if (
    !Number.isFinite(tonnage) ||
    tonnage <= 0 ||
    !Number.isInteger(safeThrust) ||
    safeThrust < 0
  )
    return undefined;

  if (input.family === 'smallCraft' || input.family === 'dropShip') {
    if (!Number.isFinite(input.originalBuildYear)) return undefined;
    const multiplier = input.clan
      ? 0.061
      : input.family === 'dropShip'
        ? dropshipEngineMultiplier(input.originalBuildYear)
        : smallCraftEngineMultiplier(input.originalBuildYear);
    return ceilToHalfTon(tonnage * safeThrust * multiplier);
  }

  if (
    input.family === 'jumpShip' ||
    input.family === 'warShip' ||
    input.family === 'spaceStation'
  ) {
    if (!Number.isFinite(input.originalBuildYear)) return undefined;
    // Jumpship.hasStationKeepingDrive (Jumpship.java:1217-1219): walkMP == 0.
    if (safeThrust === 0) {
      return roundToHalfTon(tonnage * 0.012);
    }
    const multiplier = input.primitive
      ? primitiveCapitalEngineMultiplier(input.originalBuildYear)
      : 0.06;
    return roundToHalfTon(tonnage * safeThrust * multiplier);
  }

  if (!('engineType' in input)) return undefined;
  const { engineType } = input;
  if (!engineType || !getEngineDefinition(engineType)) return undefined;
  const rating = computeAerospaceEngineRating(
    input.family === 'conventionalFighter'
      ? { family: 'conventionalFighter', tonnage, safeThrust }
      : {
          family: 'aerospaceFighter',
          tonnage,
          safeThrust,
          primitiveCockpit: input.primitiveCockpit,
        },
  );
  if (rating === undefined || !validateEngineRating(rating).isValid) {
    return undefined;
  }
  const tons = calculateEngineWeight(rating, engineType);
  // Engine.java:428-430: the generic owner still lacks the fission minimum.
  // Decline that unsupported result until the shared rule is corrected.
  if (engineType === EngineType.FISSION && tons < 5) return undefined;
  return input.family === 'conventionalFighter' &&
    (isFusionEngineType(engineType) || engineType === EngineType.FISSION)
    ? ceilToHalfTon(tons * 1.5)
    : tons;
}
