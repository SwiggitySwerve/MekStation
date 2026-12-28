/** Default movement and contract names of declared non-beast infantry motion. */

import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { InfantryMotive } from '@/types/unit/InfantryInterfaces';

import { infantryMotiveForMotionType } from './libraryMappingHelpers';

export interface DeclaredInfantryMotion {
  readonly motionType: SquadMotionType;
  readonly infantryMotive: InfantryMotive;
  readonly contractMotionType: string;
  /** Pinned ConvInfantry.java:1980-2016,2890-2893 default [groundMP, jumpMP, umuMP]. */
  readonly defaultMP: readonly [number, number, number];
}

// EntityMovementMode.java:256-305; BLKInfantryFile.java:96-111; ConvInfantry.java:1980-2016,2890-2893.
const MOTIVE_DECLARATION_MAP: Readonly<Record<string, DeclaredInfantryMotion>> =
  Object.fromEntries(
    (
      [
        ['leg|foot|inf_leg', SquadMotionType.FOOT, [1, 0, 0]],
        ['jump|inf_jump', SquadMotionType.JUMP, [1, 3, 0]],
        ['motorized|inf_motorized', SquadMotionType.MOTORIZED, [3, 0, 0]],
        ['tracked', SquadMotionType.TRACKED, [3, 0, 0]],
        ['wheeled', SquadMotionType.WHEELED, [4, 0, 0]],
        ['hover', SquadMotionType.HOVER, [5, 0, 0]],
        ['vtol|microcopter|micro-copter', SquadMotionType.VTOL, [1, 5, 0]],
        ['microlite', SquadMotionType.VTOL, [1, 6, 0]],
        ['scuba|umu|inf_umu', SquadMotionType.UMU, [1, 0, 1]],
        ['motorized scuba', SquadMotionType.UMU, [1, 0, 2]],
        ['submarine', SquadMotionType.UMU, [0, 0, 3], 'SUBMARINE'],
      ] as const
    ).flatMap(([keys, motionType, defaultMP, contractOverride]) => {
      const entry: DeclaredInfantryMotion = {
        motionType,
        infantryMotive: infantryMotiveForMotionType(motionType),
        contractMotionType: contractOverride ?? motionType.toUpperCase(),
        defaultMP,
      };
      return keys.split('|').map((key) => [key, entry] as const);
    }),
  );

/** Single-owner lookup for declared non-beast infantry motion tokens. */
export function lookupDeclaredInfantryMotion(
  rawMotion: string,
): DeclaredInfantryMotion | undefined {
  return MOTIVE_DECLARATION_MAP[rawMotion.trim().toLowerCase()];
}
