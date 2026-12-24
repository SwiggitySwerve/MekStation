import { VehicleLocation } from '@/types/construction/UnitLocation';
import {
  GamePhase,
  type IGameUnit,
  type IUnitGameState,
  type IVehicleCombatState,
  type IVehicleHitLocationResult,
  type IVTOLCrashCheckPayload,
  type VehicleAttackDirection,
} from '@/types/gameplay';

import type { D6Roller } from './diceTypes';
import type {
  INativeAttackHit,
  INativeHitEventWriter,
} from './nativeAttackHitEvents';
import type { IFlight, IStruckVehicle } from './vehicleAirborneCrash';

import { createVTOLCrashCheckEvent } from './gameEvents';
import { isFusionVehicle } from './vehicleCriticalTables';
import {
  determineVehicleHitLocation,
  type IVehicleHitLocationOptions,
} from './vehicleHitLocation';

/** What a fall from the air needs: the hex, the dice, its events and damage. */
export function vehicleFlight(
  {
    params,
    definition,
    hitOptions,
    vehicleState,
    output,
  }: {
    readonly params: INativeAttackHit;
    readonly definition: IGameUnit | undefined;
    readonly hitOptions: IVehicleHitLocationOptions;
    readonly vehicleState: IVehicleCombatState;
    readonly output: INativeHitEventWriter;
  },
  blow: (
    hitLocation: IVehicleHitLocationResult,
    damage: number,
    fallen: IStruckVehicle,
  ) => IStruckVehicle,
): Pick<
  IFlight,
  'grid' | 'tonnage' | 'fusionEngine' | 'd6' | 'report' | 'strike'
> {
  const engineType =
    vehicleState.engineType ?? definition?.vehicleInit?.engineType;
  return {
    grid: params.grid,
    tonnage: vehicleTonnage(params.targetState, definition),
    fusionEngine: engineType === undefined || isFusionVehicle(engineType),
    d6: params.d6Roller,
    report: (payload: IVTOLCrashCheckPayload) =>
      output.emit(
        createVTOLCrashCheckEvent(
          {
            gameId: output.gameId,
            sequence: output.nextSequence,
            turn: output.turn,
            phase: GamePhase.WeaponAttack,
          },
          payload,
        ),
      ),
    strike: (
      fallen: IStruckVehicle,
      side: VehicleAttackDirection,
      damage: number,
      rerollRotor: boolean,
    ) =>
      blow(
        rollFallLocation(side, hitOptions, params.d6Roller, rerollRotor),
        damage,
        fallen,
      ),
  };
}

/** Where falling damage lands; a rotor that is gone already is rolled again. */
function rollFallLocation(
  side: VehicleAttackDirection,
  options: IVehicleHitLocationOptions,
  d6: D6Roller,
  rerollRotor: boolean,
): IVehicleHitLocationResult {
  const roll = () =>
    determineVehicleHitLocation(side, d6, { ...options, hullDown: undefined });
  let hit = roll();
  while (rerollRotor && hit.location === 'rotor') hit = roll();
  return hit;
}

/** The vehicle's mass; its structure is a tenth of it where none is recorded. */
function vehicleTonnage(
  target: IUnitGameState,
  definition: IGameUnit | undefined,
): number {
  const structure: Partial<Record<string, number>> | undefined =
    definition?.vehicleInit?.structure;
  return (
    target.tonnage ??
    definition?.tonnage ??
    (structure?.[VehicleLocation.FRONT] ?? 0) * 10
  );
}
