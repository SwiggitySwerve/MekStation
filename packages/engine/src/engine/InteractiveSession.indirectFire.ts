/**
 * Interactive Session — indirect-fire collaborator.
 *
 * Implements `computeIndirectFireContext`, delegating represented spotter
 * eligibility, target beacons, occupied DropShip / altitude / offMap LOS,
 * and indirect-fire resolution to the single shared owner
 * `packages/engine/src/utils/gameplay/indirectFireSpotters.ts`.
 *
 * @spec openspec/changes/add-indirect-fire-and-spotter-network/specs/indirect-fire-system/spec.md
 */

import type { IGameState } from '@/types/gameplay/GameSessionInterfaces';
import type {
  IHexCoordinate,
  IHexGrid,
} from '@/types/gameplay/HexGridInterfaces';
import type { IIndirectFireResolution } from '@/types/gameplay/IndirectFireInterfaces';
import type { IResolveRepresentedIndirectFireInput } from '@/utils/gameplay/indirectFireResolution';

import { resolveRepresentedIndirectFire } from '@/utils/gameplay/indirectFireResolution';
import { unitToGameStateLosOccupant } from '@/utils/gameplay/indirectFireSpotters';
import {
  type ILOSCalculationOptions,
  type ILOSUnitOccupantState,
  lineOfSightOptionsFromOptionalRules,
} from '@/utils/gameplay/lineOfSight';

export type IComputeIndirectFireContextInput =
  IResolveRepresentedIndirectFireInput;

type ComputeIndirectFireContextArgs =
  | [input: IComputeIndirectFireContextInput]
  | [
      attackerId: string,
      weaponId: string,
      targetHex: IHexCoordinate,
      gameState: IGameState,
      grid: IHexGrid,
      pilotSpasByUnitId?: Readonly<Record<string, readonly string[]>>,
      targetEntityId?: string,
      optionalRules?: readonly string[],
    ];

function normalizeComputeIndirectFireContextInput(
  args: ComputeIndirectFireContextArgs,
): IComputeIndirectFireContextInput {
  if (args.length === 1) {
    return args[0];
  }
  const [
    attackerId,
    weaponId,
    targetHex,
    gameState,
    grid,
    pilotSpasByUnitId,
    targetEntityId,
    optionalRules,
  ] = args;
  return {
    attackerId,
    weaponId,
    targetHex,
    gameState,
    grid,
    pilotSpasByUnitId,
    targetEntityId,
    optionalRules,
  };
}

/**
 * Derive LOS calculation options from game state, projecting aero `altitude`,
 * `offMap`, airborne lifecycle, destruction, and exit flags through the shared
 * occupied-LOS occupant owner while preserving explicit `optionalRules`.
 */
export function lineOfSightOptionsFromGameState(
  gameState: IGameState,
  optionalRules?: readonly string[],
): ILOSCalculationOptions {
  const occupants: Record<string, ILOSUnitOccupantState> = {};
  for (const unit of Object.values(gameState.units)) {
    occupants[unit.id] = unitToGameStateLosOccupant(unit);
  }

  return {
    ...lineOfSightOptionsFromOptionalRules(optionalRules),
    occupants,
  };
}

/**
 * Derive `IIndirectFireResolution` for an attack declared from
 * `attackerId` using `weaponId` at `targetHex`.
 *
 * Pure collaborator — delegates represented spotter eligibility, occupied
 * direct/spotter LOS, airborne/altitude/offMap gates, and beacon resolution
 * to `resolveRepresentedIndirectFire`.
 */
export function computeIndirectFireContext(
  ...args: ComputeIndirectFireContextArgs
): IIndirectFireResolution {
  const input = normalizeComputeIndirectFireContextInput(args);
  return resolveRepresentedIndirectFire(input).resolution;
}
