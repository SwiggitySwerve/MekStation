import type { IGameplaySessionPort } from '@/types/gameplay/GameplaySessionPort';
import type { MapMovementKind } from '@/types/gameplay/MapMovementLegend';

import { unitHeightFromUnitData } from '@/engine/adapters/CompendiumAdapter.movementHeight';
import {
  GamePhase,
  type IGameSession,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IMovementRangeHex,
  type IUnitGameState,
  MovementType,
} from '@/types/gameplay';
import { coordToKey } from '@/utils/gameplay/hexMath';
import {
  gridWithUnitOccupants,
  resolveRuntimeMovementCapability,
} from '@/utils/gameplay/movement';
import {
  deriveMovementRangeHexForDestination,
  deriveReachableHexes,
} from '@/utils/gameplay/movement/reachable';
import { viewerKnownSessionUnits } from '@/utils/gameplay/viewerVisibility';

import {
  buildMovementModeSeedPlan,
  type getPlannedMovementForSelectedUnit,
  mergeJumpMovementRangeHexes,
  mergeRunMovementRangeHexes,
  movementTypeFromLegendSelection,
  type IEffectiveMovementMps,
} from './movementPlan';

interface BaseMovementRangeParams {
  readonly interactiveSession: IGameplaySessionPort | null;
  readonly selectedUnitState:
    | IGameSession['currentState']['units'][string]
    | null;
  readonly capability: IMovementCapability | null;
  readonly movementGrid: IHexGrid | null;
  readonly canProjectMovement: boolean;
  readonly movementType: MovementType;
  readonly environmentalConditions: IGameSession['config']['environmentalConditions'];
  readonly optionalRules: readonly string[];
  readonly hasJustStood?: boolean;
}

export function getRawMovementCapability(
  interactiveSession: IGameplaySessionPort | null,
  selectedUnitId: string | null,
): IMovementCapability | null {
  if (!interactiveSession || !selectedUnitId) return null;
  return interactiveSession.getMovementCapability(selectedUnitId);
}

export function getSelectedUnitState(
  session: IGameSession | null,
  selectedUnitId: string | null,
): IGameSession['currentState']['units'][string] | null {
  if (!session || !selectedUnitId) return null;
  return session.currentState.units[selectedUnitId] ?? null;
}

export function getSelectedUnitInfo(
  session: IGameSession | null,
  selectedUnitId: string | null,
): IGameSession['units'][number] | null {
  if (!session || !selectedUnitId) return null;
  return session.units.find((unit) => unit.id === selectedUnitId) ?? null;
}

export function resolveMovementCapability(
  rawMovementCapability: IMovementCapability | null,
  selectedUnitState: IGameSession['currentState']['units'][string] | null,
): IMovementCapability | null {
  if (!rawMovementCapability || !selectedUnitState) {
    return rawMovementCapability;
  }
  return (
    resolveRuntimeMovementCapability(
      selectedUnitState,
      rawMovementCapability,
    ) ?? rawMovementCapability
  );
}

/**
 * A player has no movement data of an enemy vehicle. Its height, which decides
 * who may pass over it, follows from what everyone sees of it.
 */
function withPublicHeights(
  units: Readonly<Record<string, IUnitGameState>>,
  capabilityOf: IGameplaySessionPort['getMovementCapability'],
): Readonly<Record<string, IUnitGameState>> {
  return Object.fromEntries(
    Object.entries(units).map(([id, unit]) => {
      if (
        unit.combatState?.kind !== 'vehicle' ||
        unit.unitHeight !== undefined ||
        capabilityOf(id)
      )
        return [id, unit];
      const unitHeight = unitHeightFromUnitData({
        unitType: unit.unitType,
        motionType: unit.combatState.state.motionType,
        tonnage: unit.tonnage,
      });
      return [id, unitHeight === undefined ? unit : { ...unit, unitHeight }];
    }),
  );
}

export function buildMovementGrid(
  interactiveSession: IGameplaySessionPort | null,
  session: IGameSession | null,
  selectedUnitState: IGameSession['currentState']['units'][string] | null,
  viewerSide?: import('@/types/gameplay').GameSide,
): IHexGrid | null {
  if (!interactiveSession) return null;
  const baseGrid = interactiveSession.getGrid();
  return session
    ? gridWithUnitOccupants(
        baseGrid,
        withPublicHeights(
          viewerKnownSessionUnits(session, baseGrid, viewerSide),
          (id) => interactiveSession.getMovementCapability(id),
        ),
        selectedUnitState ?? undefined,
        (id) => interactiveSession.getMovementCapability(id),
        session.currentState,
      )
    : baseGrid;
}

export function deriveBaseMovementRangeHexes({
  interactiveSession,
  selectedUnitState,
  capability,
  movementGrid,
  canProjectMovement,
  movementType,
  environmentalConditions,
  optionalRules,
  hasJustStood,
}: BaseMovementRangeParams): readonly IMovementRangeHex[] {
  if (
    !interactiveSession ||
    !selectedUnitState ||
    !capability ||
    !movementGrid ||
    !canProjectMovement ||
    movementType === MovementType.Stationary
  ) {
    return [];
  }

  const deriveFor = (mode: MovementType): readonly IMovementRangeHex[] =>
    deriveReachableHexes(
      selectedUnitState,
      mode,
      movementGrid,
      capability,
      'normal',
      { environmentalConditions, optionalRules, hasJustStood },
    );
  const primary = deriveFor(movementType);

  if (movementType === MovementType.Jump) {
    return mergeJumpMovementRangeHexes(
      primary,
      deriveFor(MovementType.Run),
      deriveFor(MovementType.Walk),
    );
  }

  if (movementType !== MovementType.Run) return primary;

  return mergeRunMovementRangeHexes(primary, deriveFor(MovementType.Walk));
}

export function buildMovementRangeLookup(
  movementRangeHexes: readonly IMovementRangeHex[],
): Map<string, IMovementRangeHex> {
  const lookup = new Map<string, IMovementRangeHex>();
  for (const entry of movementRangeHexes) {
    lookup.set(coordToKey(entry.hex), entry);
  }
  return lookup;
}

export function deriveHoveredMovementProjection(params: {
  readonly hoveredHex: IHexCoordinate | null;
  readonly interactiveSession: IGameplaySessionPort | null;
  readonly selectedUnitState:
    | IGameSession['currentState']['units'][string]
    | null;
  readonly capability: IMovementCapability | null;
  readonly movementGrid: IHexGrid | null;
  readonly canProjectMovement: boolean;
  readonly movementType: MovementType;
  readonly baseMovementRangeLookup: Map<string, IMovementRangeHex>;
  readonly environmentalConditions?: IGameSession['config']['environmentalConditions'];
  readonly optionalRules: readonly string[];
  readonly hasJustStood?: boolean;
}): IMovementRangeHex | null {
  const {
    hoveredHex,
    interactiveSession,
    selectedUnitState,
    capability,
    movementGrid,
    canProjectMovement,
    movementType,
    baseMovementRangeLookup,
    environmentalConditions,
    optionalRules,
    hasJustStood,
  } = params;
  if (
    !hoveredHex ||
    !interactiveSession ||
    !selectedUnitState ||
    !capability ||
    !movementGrid ||
    !canProjectMovement ||
    movementType === MovementType.Stationary ||
    baseMovementRangeLookup.has(coordToKey(hoveredHex))
  ) {
    return null;
  }

  return deriveMovementRangeHexForDestination(
    selectedUnitState,
    movementType,
    movementGrid,
    capability,
    hoveredHex,
    'normal',
    { environmentalConditions, optionalRules, hasJustStood },
  );
}

export function getHoveredMovementRangeHex(
  hoveredHex: IHexCoordinate | null,
  movementRangeLookup: Map<string, IMovementRangeHex>,
): IMovementRangeHex | undefined {
  if (!hoveredHex) return undefined;
  return movementRangeLookup.get(coordToKey(hoveredHex));
}

export function buildSelectedMovementModePlan(params: {
  readonly mode: MapMovementKind;
  readonly canProjectMovement: boolean;
  readonly selectedUnitState:
    | IGameSession['currentState']['units'][string]
    | null;
  readonly effectiveMovementMps: IEffectiveMovementMps | null;
}): ReturnType<typeof buildMovementModeSeedPlan> | null {
  const { mode, canProjectMovement, selectedUnitState, effectiveMovementMps } =
    params;
  if (!canProjectMovement || !selectedUnitState) return null;
  const selectedMovementType = movementTypeFromLegendSelection(mode);
  if (
    selectedMovementType === MovementType.Jump &&
    !effectiveMovementMps?.jumpMP
  ) {
    return null;
  }
  return buildMovementModeSeedPlan({
    selectedUnitState,
    movementType: selectedMovementType,
  });
}

export function shouldClearPlannedMovement(params: {
  readonly plannedMovement: unknown;
  readonly plannedMovementForSelected: ReturnType<
    typeof getPlannedMovementForSelectedUnit
  >;
  readonly canProjectMovement: boolean;
  readonly phase: GamePhase | undefined;
}): boolean {
  const {
    plannedMovement,
    plannedMovementForSelected,
    canProjectMovement,
    phase,
  } = params;
  if (!plannedMovement) return false;
  if (!plannedMovementForSelected) return true;
  if (!canProjectMovement) return true;
  return phase !== GamePhase.Movement;
}
