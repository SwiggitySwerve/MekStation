import type {
  IHexGrid,
  IMovementRangeHex,
  IUnitGameState,
  IUnitToken,
} from '@/types/gameplay';
import type { MapMovementPointLegendState } from '@/types/gameplay/MapMovementLegend';
import type { ICommittedMovementValidationInput } from '@/utils/gameplay/movement/commitValidation';

import { Facing, GameSide, MovementType } from '@/types/gameplay';
import { createAerospaceCombatState } from '@/utils/gameplay/aerospace/state';
import { deriveMovementRangeHexForDestination } from '@/utils/gameplay/movement/reachable';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';

import {
  createTacticalMapPlayerMechToken,
  createTacticalMapTerrainGrid,
  createTacticalMapUnitState,
  requireTacticalMapMovementProjection,
} from './tactical-map.fixture-helpers';
import {
  tacticalMapLamBaseCapability,
  tacticalMapLamConversionSelectedHex,
  tacticalMapLamFighterConversionHexTerrain,
} from './tactical-map.lam-conversion-scenario';
import { tacticalMapWalkLegend } from './tactical-map.scenario-helpers';

const tacticalMapLamAirborneFighterDestination = { q: 1, r: 0 } as const;

const tacticalMapLamAirborneFighterCapability = tacticalMapLamBaseCapability();

function tacticalMapLamAirborneCombatState() {
  return {
    kind: 'aero' as const,
    state: createAerospaceCombatState({
      maxSI: 3,
      armorByArc: { nose: 1, leftWing: 1, rightWing: 1, aft: 1 },
      heatSinks: 10,
      fuelPoints: 20,
      safeThrust: 2,
      maxThrust: 3,
      altitude: 1,
      currentVelocity: 2,
      nextVelocity: 2,
      airborneState: 'airborne',
    }),
  };
}

const tacticalMapLamAirborneFighterUnit: IUnitGameState =
  createTacticalMapUnitState({
    id: 'attacker',
    side: GameSide.Player,
    position: tacticalMapLamConversionSelectedHex,
    facing: Facing.Northeast,
    conversionMode: 'fighter',
    combatState: tacticalMapLamAirborneCombatState(),
  });

const tacticalMapLamAirborneAirMekUnit: IUnitGameState = {
  ...tacticalMapLamAirborneFighterUnit,
  conversionMode: 'airmek',
  combatState: tacticalMapLamAirborneCombatState(),
};

function tacticalMapLamAirborneFighterGrid(): IHexGrid {
  return createTacticalMapTerrainGrid(
    tacticalMapLamFighterConversionHexTerrain,
  );
}

const tacticalMapLamAirborneFighterResolvedCapability =
  resolveRuntimeMovementCapability(
    tacticalMapLamAirborneFighterUnit,
    tacticalMapLamAirborneFighterCapability,
  ) ?? tacticalMapLamAirborneFighterCapability;
const tacticalMapLamAirborneAirMekResolvedCapability =
  resolveRuntimeMovementCapability(
    tacticalMapLamAirborneAirMekUnit,
    tacticalMapLamAirborneFighterCapability,
  ) ?? tacticalMapLamAirborneFighterCapability;

export const tacticalMapLamAirborneFighterTokens: readonly IUnitToken[] = [
  createTacticalMapPlayerMechToken({
    unitId: 'attacker',
    name: 'LAM Airborne Fighter Mode',
    designation: 'LAF',
    position: tacticalMapLamConversionSelectedHex,
  }),
];

export const tacticalMapLamAirborneFighterMovementRange: readonly IMovementRangeHex[] =
  [
    requireTacticalMapMovementProjection(
      deriveMovementRangeHexForDestination(
        tacticalMapLamAirborneFighterUnit,
        MovementType.Walk,
        tacticalMapLamAirborneFighterGrid(),
        tacticalMapLamAirborneFighterCapability,
        tacticalMapLamAirborneFighterDestination,
      ),
    ),
  ];

export const tacticalMapLamAirborneAirMekMovementRange: readonly IMovementRangeHex[] =
  [
    requireTacticalMapMovementProjection(
      deriveMovementRangeHexForDestination(
        tacticalMapLamAirborneAirMekUnit,
        MovementType.Walk,
        tacticalMapLamAirborneFighterGrid(),
        tacticalMapLamAirborneFighterCapability,
        tacticalMapLamAirborneFighterDestination,
      ),
    ),
  ];

export const tacticalMapLamAirborneFighterMpLegend: MapMovementPointLegendState =
  tacticalMapWalkLegend(tacticalMapLamAirborneFighterResolvedCapability);

export const tacticalMapLamAirborneAirMekMpLegend: MapMovementPointLegendState =
  tacticalMapWalkLegend(tacticalMapLamAirborneAirMekResolvedCapability);

function tacticalMapLamAirborneCommitInput(
  unit: IUnitGameState,
): ICommittedMovementValidationInput {
  return {
    grid: tacticalMapLamAirborneFighterGrid(),
    unit,
    to: tacticalMapLamAirborneFighterDestination,
    facing: Facing.Northeast,
    movementType: MovementType.Walk,
    capability: tacticalMapLamAirborneFighterCapability,
    path: [
      tacticalMapLamConversionSelectedHex,
      tacticalMapLamAirborneFighterDestination,
    ],
  };
}

export function tacticalMapLamAirborneFighterCommitInput(): ICommittedMovementValidationInput {
  return tacticalMapLamAirborneCommitInput(tacticalMapLamAirborneFighterUnit);
}

export function tacticalMapLamAirborneAirMekCommitInput(): ICommittedMovementValidationInput {
  return tacticalMapLamAirborneCommitInput(tacticalMapLamAirborneAirMekUnit);
}
