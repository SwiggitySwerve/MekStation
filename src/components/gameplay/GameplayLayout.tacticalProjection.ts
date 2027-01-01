import { useMemo } from 'react';

import type {
  GameSide,
  ICombatRangeHex,
  IEnvironmentalConditions,
  IGameEvent,
  IGameState,
  IHexCoordinate,
  IHexGrid,
  IHexTerrain,
  IMovementRangeHex,
  IUnitToken,
  IWeaponStatus,
} from '@/types/gameplay';
import type {
  ITacticalMapHexProjection,
  ITacticalMapProjectionFrame,
} from '@/utils/gameplay/tacticalMapProjection';

import { withSameHexMovementOptions } from '@/lib/battle-session/planning/movementRangeOptions';
import { GamePhase } from '@/types/gameplay';
import { type IBoardSize, boardHexes } from '@/utils/gameplay/boardShape';
import { deriveSharedCombatRangeHexes } from '@/utils/gameplay/combatProjection.shared';
import {
  combatProjectionStateInputs,
  combatStateForProjection,
} from '@/utils/gameplay/combatProjection.state';
import { selectCombatProjectionWeapons } from '@/utils/gameplay/combatProjection.weaponSelection';
import { coordToKey, hexEquals } from '@/utils/gameplay/hexMath';
import {
  buildTacticalMapHexProjection,
  buildTacticalMapHexProjectionLookup,
} from '@/utils/gameplay/tacticalMapProjection';
import { viewerKnownCombatState } from '@/utils/gameplay/viewerTokenVisibility';

import { useBoardSize } from './useBoardSize';

export interface BuildGameplayTacticalProjectionFrameParams {
  readonly sessionId: string;
  readonly boardSize: IBoardSize;
  readonly currentState: IGameState;
  readonly events?: readonly IGameEvent[];
  readonly selectedUnitId: string | null;
  readonly activeTargetId: string | null;
  readonly playerSide: GameSide;
  readonly tokens: readonly IUnitToken[];
  readonly hexTerrain: readonly IHexTerrain[];
  readonly movementRange: readonly IMovementRangeHex[];
  readonly hoverMovementInfo?: IMovementRangeHex;
  readonly grid: IHexGrid | null;
  readonly unitWeapons: Record<string, readonly IWeaponStatus[]>;
  readonly selectedWeaponIds?: readonly string[];
  readonly optionalRules?: readonly string[];
  readonly environmentalConditions?: IEnvironmentalConditions;
  /** This terrain with nothing projected on it: `buildBareLookup`. */
  readonly bareLookup?: ReadonlyMap<string, ITacticalMapHexProjection>;
}

/**
 * The shared frame, built in three steps so that a hex keeps its projection
 * object, and its map cell is not drawn again, until its own facts change:
 * the bare terrain, then the ranges of the selected unit, then the one
 * hovered hex.
 */
export function useGameplayTacticalProjection({
  sessionId,
  boardSize: givenSize,
  currentState,
  events,
  selectedUnitId,
  activeTargetId,
  playerSide,
  tokens,
  hexTerrain,
  movementRange,
  hoverMovementInfo,
  grid,
  unitWeapons,
  selectedWeaponIds,
  optionalRules,
  environmentalConditions,
}: Omit<BuildGameplayTacticalProjectionFrameParams, 'bareLookup'>): {
  readonly tacticalProjectionFrame: ITacticalMapProjectionFrame;
  readonly movementProjectionByHex: Readonly<Record<string, IMovementRangeHex>>;
} {
  const boardSize = useBoardSize(givenSize);
  const bareLookup = useMemo(
    () => buildBareLookup(boardSize, hexTerrain),
    [boardSize, hexTerrain],
  );
  const restingFrame = useMemo(
    () =>
      buildGameplayTacticalProjectionFrame({
        sessionId,
        boardSize,
        currentState,
        events,
        selectedUnitId,
        activeTargetId,
        playerSide,
        tokens,
        hexTerrain,
        movementRange,
        grid,
        unitWeapons,
        selectedWeaponIds,
        optionalRules,
        environmentalConditions,
        bareLookup,
      }),
    [
      activeTargetId,
      bareLookup,
      currentState,
      events,
      environmentalConditions,
      grid,
      hexTerrain,
      boardSize,
      movementRange,
      optionalRules,
      playerSide,
      selectedUnitId,
      selectedWeaponIds,
      sessionId,
      tokens,
      unitWeapons,
    ],
  );
  const tacticalProjectionFrame = useMemo(
    () => withHoveredHex(restingFrame, movementRange, hoverMovementInfo),
    [restingFrame, movementRange, hoverMovementInfo],
  );
  const movementProjectionByHex = useMemo(
    () => movementProjectionByHexFromFrame(tacticalProjectionFrame),
    [tacticalProjectionFrame],
  );

  return { tacticalProjectionFrame, movementProjectionByHex };
}

export function buildGameplayTacticalProjectionFrame({
  sessionId,
  boardSize,
  currentState,
  events,
  selectedUnitId,
  activeTargetId,
  playerSide,
  tokens,
  hexTerrain,
  movementRange,
  hoverMovementInfo,
  grid,
  unitWeapons,
  selectedWeaponIds,
  optionalRules,
  environmentalConditions,
  bareLookup,
}: BuildGameplayTacticalProjectionFrameParams): ITacticalMapProjectionFrame {
  const hexes = boardHexes(boardSize);
  const terrainLookup = buildTerrainLookup(hexTerrain);
  const movementRangeLookup = buildMovementRangeLookup(movementRange);
  const combatRangeLookup = buildCombatRangeLookup({
    currentState,
    events,
    selectedUnitId,
    activeTargetId,
    playerSide,
    tokens,
    hexes,
    grid,
    unitWeapons,
    selectedWeaponIds,
    optionalRules,
    environmentalConditions,
  });

  const restingFrame: ITacticalMapProjectionFrame = {
    source: 'shared-engine-projection',
    sourceId: `${sessionId}:${currentState.phase}:${selectedUnitId ?? 'none'}`,
    label: 'GameplayLayout shared tactical projection frame',
    lookup: buildTacticalMapHexProjectionLookup({
      hexes,
      terrainLookup,
      movementRangeLookup,
      combatRangeLookup,
      bareLookup,
    }),
  };
  return withHoveredHex(restingFrame, movementRange, hoverMovementInfo);
}

function buildBareLookup(
  boardSize: IBoardSize,
  hexTerrain: readonly IHexTerrain[],
): ReadonlyMap<string, ITacticalMapHexProjection> {
  return buildTacticalMapHexProjectionLookup({
    hexes: boardHexes(boardSize),
    terrainLookup: buildTerrainLookup(hexTerrain),
    movementRangeLookup: new Map(),
    combatRangeLookup: new Map(),
  });
}

/**
 * The live hover row changes the facts of its own hex only. Route previews
 * and the unreachable mark reach the map as separate props.
 */
function withHoveredHex(
  restingFrame: ITacticalMapProjectionFrame,
  movementRange: readonly IMovementRangeHex[],
  hoverMovementInfo: IMovementRangeHex | undefined,
): ITacticalMapProjectionFrame {
  if (!hoverMovementInfo) return restingFrame;
  const key = coordToKey(hoverMovementInfo.hex);
  const resting = restingFrame.lookup.get(key);
  if (!resting) return restingFrame;
  const rangeRows = movementRange.filter(({ hex }) =>
    hexEquals(hex, resting.hex),
  );
  const hovered = buildTacticalMapHexProjection({
    hex: resting.hex,
    terrain: resting.terrain,
    movement: withSameHexMovementOptions(
      withHoverMovementRows(rangeRows, hoverMovementInfo),
    ),
    combat: resting.combat,
    combatLosBlockerFor: resting.combatLosBlockerFor,
    inLegacyAttackRange: false,
  });
  return {
    ...restingFrame,
    lookup: new Map(restingFrame.lookup).set(key, hovered),
  };
}

function movementProjectionByHexFromFrame(
  frame: ITacticalMapProjectionFrame,
): Readonly<Record<string, IMovementRangeHex>> {
  const byHex: Record<string, IMovementRangeHex> = {};
  frame.lookup.forEach((projection, key) => {
    if (projection.movement) byHex[key] = projection.movement;
  });
  return byHex;
}

function buildTerrainLookup(
  hexTerrain: readonly IHexTerrain[],
): ReadonlyMap<string, IHexTerrain> {
  return new Map(
    hexTerrain.map((terrain) => [coordToKey(terrain.coordinate), terrain]),
  );
}

function buildMovementRangeLookup(
  movementRange: readonly IMovementRangeHex[],
): ReadonlyMap<string, IMovementRangeHex> {
  const grouped = new Map<string, IMovementRangeHex[]>();
  for (const movement of movementRange) {
    const key = coordToKey(movement.hex);
    const entries = grouped.get(key) ?? [];
    entries.push(movement);
    grouped.set(key, entries);
  }

  const lookup = new Map<string, IMovementRangeHex>();
  grouped.forEach((entries, key) => {
    lookup.set(key, withSameHexMovementOptions(entries));
  });
  return lookup;
}

/** One row per mode; a merged envelope row expands into its alternatives. */
function movementRowsByMode(
  movement: IMovementRangeHex,
): readonly IMovementRangeHex[] {
  const options = movement.movementModeOptions;
  if (!options || options.length <= 1) return [movement];
  return options.map((option) => ({
    ...movement,
    ...option,
    movementModeOptions: undefined,
  }));
}

function sameMovementMode(a: IMovementRangeHex, b: IMovementRangeHex): boolean {
  return a.movementType === b.movementType && a.movementMode === b.movementMode;
}

/**
 * The live hover row is often the hex's own range row (the composer passes
 * the merged envelope row back). It replaces that hex's row for the same mode,
 * so its cost breakdown wins, but never duplicates a mode or hides a
 * reachable one.
 */
function withHoverMovementRows(
  rangeRows: readonly IMovementRangeHex[],
  hoverMovementInfo: IMovementRangeHex,
): IMovementRangeHex[] {
  const baseRows = rangeRows.flatMap(movementRowsByMode);
  const hoverRows = movementRowsByMode(hoverMovementInfo).filter(
    (hoverRow) =>
      hoverRow.reachable ||
      !baseRows.some(
        (baseRow) => baseRow.reachable && sameMovementMode(baseRow, hoverRow),
      ),
  );
  return [
    ...baseRows.filter(
      (baseRow) =>
        !hoverRows.some((hoverRow) => sameMovementMode(baseRow, hoverRow)),
    ),
    ...hoverRows,
  ];
}

function buildCombatRangeLookup({
  currentState,
  events,
  selectedUnitId,
  activeTargetId,
  playerSide,
  tokens,
  hexes,
  grid,
  unitWeapons,
  selectedWeaponIds,
  optionalRules,
  environmentalConditions,
}: {
  readonly currentState: IGameState;
  readonly events?: readonly IGameEvent[];
  readonly selectedUnitId: string | null;
  readonly activeTargetId: string | null;
  readonly playerSide: GameSide;
  readonly tokens: readonly IUnitToken[];
  readonly hexes: readonly IHexCoordinate[];
  readonly grid: IHexGrid | null;
  readonly unitWeapons: Record<string, readonly IWeaponStatus[]>;
  readonly selectedWeaponIds?: readonly string[];
  readonly optionalRules?: readonly string[];
  readonly environmentalConditions?: IEnvironmentalConditions;
}): ReadonlyMap<string, ICombatRangeHex> {
  const lookup = new Map<string, ICombatRangeHex>();
  if (!selectedUnitId || !grid || currentState.phase !== GamePhase.WeaponAttack)
    return lookup;

  const attacker = tokens.find((token) => token.unitId === selectedUnitId);
  if (!attacker || attacker.side !== playerSide) return lookup;

  const weapons = selectCombatProjectionWeapons(
    unitWeapons[selectedUnitId] ?? [],
    selectedWeaponIds,
  );
  if (weapons.length === 0) return lookup;

  for (const combatInfo of deriveSharedCombatRangeHexes({
    attacker,
    targetUnitId: activeTargetId,
    hexes,
    grid,
    tokens,
    weapons,
    ...combatProjectionStateInputs(currentState, events),
    // View-only: LOS blockers and units come from what the viewer can see,
    // the same units as the hover LOS line (`viewerKnownUnits`).
    combatState: combatStateForProjection(
      viewerKnownCombatState(currentState, tokens),
    ),
    optionalRules,
    environmentalConditions,
  })) {
    lookup.set(coordToKey(combatInfo.hex), combatInfo);
  }
  return lookup;
}
