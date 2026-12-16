import { useMemo } from 'react';

import type { ICombatRangeHex } from '@/types/gameplay';
import type { ITacticalMapProjectionFrame } from '@/utils/gameplay/tacticalMapProjection';

import {
  viewerKnownTokenHexes,
  viewerKnownTokenPosition,
} from '@/components/gameplay/fogVisibility';
import { useScreenShake } from '@/hooks/useScreenShake';
import { useAnimationQueue } from '@/stores/useAnimationQueue';
import { GameSide } from '@/types/gameplay';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { buildTacticalMapHexProjectionLookup } from '@/utils/gameplay/tacticalMapProjection';

import type { HexMapDisplayState } from './HexMapDisplay.stateTypes';
import type { HexMapDisplayProps } from './HexMapDisplay.types';

import { useCellInteractions } from './HexMapDisplay.cellInteractions';
import {
  useHasActiveMovementAnimation,
  useIsometricForegroundUnitIds,
  useLegacyAttackRangeLookup,
  useRenderedHexes,
  useSelectedToken,
} from './HexMapDisplay.derivedStateHooks';
import { buildIsometricSceneItems } from './HexMapDisplay.isometric';
import {
  buildEffectiveHexTerrainFromProjectionFrame,
  EMPTY_ATTACK_RANGE,
  EMPTY_EVENTS,
  EMPTY_HEX_TERRAIN,
  EMPTY_HIGHLIGHT_PATH,
  EMPTY_MOVEMENT_RANGE,
  EMPTY_SELECTED_WEAPON_IDS,
  EMPTY_UNIT_WEAPONS,
} from './HexMapDisplay.stateDefaults';
import {
  useCombatRangeLookup,
  useCombatProjectionValidTargetUnitIds,
  useHexGrid,
  useHighlightPathLookup,
  useIsometricOccluderInfo,
  useIsometricOcclusionIds,
  useIsometricOcclusionInfo,
  useIsometricOcclusionInfos,
  useIsometricOcclusionInfosByUnit,
  useMovementAnimationsByUnit,
  useMovementRangeLookup,
  useOrderedTokens,
  useTerrainLookup,
} from './HexMapDisplay.stateHooks';
import {
  useSelectedCombatProjectionState,
  useSelectedWeaponMaxRange,
  useSelectedWeaponVisibleFiringArcs,
} from './HexMapDisplay.weaponStateHooks';
import { getMapProjectionTransform, isIsometricProjection } from './projection';
import { generateHexesInRadius } from './renderHelpers';
import { useMapInteraction } from './useMapInteraction';

export const ELEVATION_BADGE_MIN_ZOOM = 0.75;

export function useHexMapDisplayState({
  mapId = 'default-map',
  radius,
  tokens: suppliedTokens,
  events = EMPTY_EVENTS,
  selectedHex,
  hexTerrain = EMPTY_HEX_TERRAIN,
  movementRange = EMPTY_MOVEMENT_RANGE,
  tacticalProjectionFrame: suppliedTacticalProjectionFrame,
  attackRange = EMPTY_ATTACK_RANGE,
  targetUnitId = null,
  unitWeapons = EMPTY_UNIT_WEAPONS,
  selectedWeaponIds = EMPTY_SELECTED_WEAPON_IDS,
  combatState = null,
  optionalRules,
  environmentalConditions,
  friendlySide = GameSide.Player,
  highlightPath = EMPTY_HIGHLIGHT_PATH,
  hoverMpCost,
  hoverUnreachable = false,
  onHexClick,
  onHexHover,
  onTokenClick,
  onTokenDoubleClick,
  onInteractionReady,
  projectionMode = 'topDown',
  showCoordinates = false,
}: HexMapDisplayProps): HexMapDisplayState {
  const activeAnimations = useAnimationQueue((s) => s.active);
  const hexes = useMemo(() => generateHexesInRadius(radius), [radius]);
  const effectiveHexTerrain = useMemo(
    () =>
      buildEffectiveHexTerrainFromProjectionFrame(
        hexTerrain,
        suppliedTacticalProjectionFrame,
      ),
    [hexTerrain, suppliedTacticalProjectionFrame],
  );
  const terrainLookup = useTerrainLookup(effectiveHexTerrain);
  const cameraFitHexes = useMemo(
    () => viewerKnownTokenHexes(suppliedTokens),
    [suppliedTokens],
  );
  const interaction = useMapInteraction(
    radius,
    projectionMode,
    cameraFitHexes,
    { hexes, terrainLookup },
    onInteractionReady,
  );
  const projectionTransform = getMapProjectionTransform(
    interaction.projectionMode,
    interaction.isometricRotationStep,
  );
  const isIsometricView = isIsometricProjection(interaction.projectionMode);
  const raised = interaction.tabletop != null;
  // A ghost may be drawn only at an actually observed position. In
  // particular, the original token's position can still be its live hex.
  const tokens = useMemo(
    () =>
      suppliedTokens.filter(
        (token) => viewerKnownTokenPosition(token) !== null,
      ),
    [suppliedTokens],
  );
  const screenShake = useScreenShake({ events, tokens });
  const showElevationBadges =
    !isIsometricView &&
    interaction.showElevationBadges &&
    interaction.zoom >= ELEVATION_BADGE_MIN_ZOOM;
  const movementRangeLookup = useMovementRangeLookup(movementRange);
  const highlightPathIndexLookup = useHighlightPathLookup(highlightPath);
  const hexGrid = useHexGrid(effectiveHexTerrain, hexes, radius);

  const renderedHexes = useRenderedHexes({
    hexes,
    isIsometricView: isIsometricView || raised,
    rotationStep: interaction.isometricRotationStep,
    terrainLookup,
  });

  const { selectedToken, selectedUnitPosition } = useSelectedToken(tokens);
  const movementAnimationsByUnit = useMovementAnimationsByUnit(
    activeAnimations,
    mapId,
  );
  const orderedTokens = useOrderedTokens({
    tokens,
    isIsometricView: isIsometricView || raised,
    terrainLookup,
    rotationStep: interaction.isometricRotationStep,
    movementAnimationsByUnit,
  });
  const hasActiveMovementAnimation = useHasActiveMovementAnimation({
    activeAnimations,
    mapId,
  });
  const {
    hasConfiguredWeaponList,
    isWeaponCombatProjectionEnabled,
    operationalWeapons,
    projectedCombatWeapons,
  } = useSelectedCombatProjectionState({
    combatState,
    selectedToken,
    selectedWeaponIds,
    unitWeapons,
  });
  const derivedCombatRangeLookup = useCombatRangeLookup({
    // A supplied frame already carries the combat projection (perf P5).
    selectedToken: suppliedTacticalProjectionFrame ? null : selectedToken,
    friendlySide,
    hasConfiguredWeaponList: isWeaponCombatProjectionEnabled,
    hexes,
    hexGrid,
    tokens,
    weapons: projectedCombatWeapons,
    targetUnitId,
    combatState,
    events,
    optionalRules,
    environmentalConditions,
  });
  const legacyAttackRangeLookup = useLegacyAttackRangeLookup({
    attackRange,
    enabled: !hasConfiguredWeaponList,
  });
  const derivedTacticalMapProjectionLookup = useMemo(
    () =>
      buildTacticalMapHexProjectionLookup({
        hexes,
        terrainLookup,
        movementRangeLookup,
        combatRangeLookup: derivedCombatRangeLookup,
        highlightPathIndexLookup,
        legacyAttackRangeLookup,
      }),
    [
      derivedCombatRangeLookup,
      hexes,
      highlightPathIndexLookup,
      legacyAttackRangeLookup,
      movementRangeLookup,
      terrainLookup,
    ],
  );
  const tacticalMapProjectionFrame = useMemo<ITacticalMapProjectionFrame>(
    () =>
      suppliedTacticalProjectionFrame ?? {
        source: 'hex-map-derived-fallback',
        lookup: derivedTacticalMapProjectionLookup,
        label: 'HexMapDisplay locally derived projection fallback',
      },
    [derivedTacticalMapProjectionLookup, suppliedTacticalProjectionFrame],
  );
  const tacticalMapProjectionLookup = tacticalMapProjectionFrame.lookup;
  const combatRangeLookup = useMemo<
    ReadonlyMap<string, ICombatRangeHex>
  >(() => {
    if (!suppliedTacticalProjectionFrame) return derivedCombatRangeLookup;

    const lookup = new Map<string, ICombatRangeHex>();
    tacticalMapProjectionLookup.forEach((projection, key) => {
      if (projection.combat) lookup.set(key, projection.combat);
    });
    return lookup;
  }, [
    derivedCombatRangeLookup,
    suppliedTacticalProjectionFrame,
    tacticalMapProjectionLookup,
  ]);
  const combatProjectionValidTargetUnitIds =
    useCombatProjectionValidTargetUnitIds({
      combatRangeLookup,
      enabled:
        isWeaponCombatProjectionEnabled ||
        (suppliedTacticalProjectionFrame !== undefined &&
          combatRangeLookup.size > 0),
    });
  const tacticalProjectionMissingHexKeys = useMemo(
    () =>
      renderedHexes
        .map(coordToKey)
        .filter((key) => !tacticalMapProjectionLookup.has(key)),
    [renderedHexes, tacticalMapProjectionLookup],
  );
  // Audit 2026-06-09 G (W5.1a): ONE occlusion sweep per render pass.
  // The list is derived first; the by-unit "first hit" map below is
  // derived FROM that list instead of running a second identical
  // `deriveIsometricTerrainOcclusionInfo` sweep with the same inputs.
  const isometricTerrainOcclusionInfos = useIsometricOcclusionInfos({
    isIsometricView,
    tokens,
    terrainLookup,
    rotationStep: interaction.isometricRotationStep,
  });
  const isometricTerrainOcclusionInfoByUnit = useIsometricOcclusionInfo({
    isIsometricView,
    isometricTerrainOcclusionInfos,
  });
  const isometricTerrainOcclusionInfosByUnit = useIsometricOcclusionInfosByUnit(
    {
      isIsometricView,
      isometricTerrainOcclusionInfos,
    },
  );
  const isometricTerrainOccluderInfoByHex = useIsometricOccluderInfo({
    isIsometricView,
    isometricTerrainOcclusionInfos,
  });
  const isometricOcclusionUnitIds = useIsometricOcclusionIds({
    isIsometricView,
    tokens,
    combatRangeLookup,
    combatProjectionValidTargetUnitIds,
    isometricTerrainOcclusionInfoByUnit,
  });
  const isometricForegroundUnitIds = useIsometricForegroundUnitIds({
    isometricOcclusionUnitIds,
    movementAnimationsByUnit,
  });
  const isometricSceneItems = useMemo(
    () =>
      buildIsometricSceneItems({
        isIsometricView,
        renderedHexes,
        tokens,
        terrainLookup,
        rotationStep: interaction.isometricRotationStep,
        foregroundUnitIds: isometricForegroundUnitIds,
      }),
    [
      interaction.isometricRotationStep,
      isIsometricView,
      isometricForegroundUnitIds,
      renderedHexes,
      terrainLookup,
      tokens,
    ],
  );
  const selectedWeaponMaxRange = useSelectedWeaponMaxRange({
    hasConfiguredWeaponList,
    operationalWeapons,
    selectedUnitPosition,
    attackRange,
    radius,
  });
  const visibleFiringArcs = useSelectedWeaponVisibleFiringArcs({
    hasConfiguredWeaponList,
    operationalWeapons,
  });

  const cellInteractions = useCellInteractions({
    onHexHover,
    onHexClick,
    onTokenClick,
    onTokenDoubleClick,
    hoverUnreachable,
    hoverMpCost,
    isometricTerrainOccluderInfoByHex,
    isIsometricView,
    selectedHex,
    showCoordinates,
    showElevationBadges,
    tacticalMapProjectionLookup,
    terrainLookup,
    projectionMode: interaction.projectionMode,
  });

  return {
    mapId,
    tokens,
    events,
    screenShake,
    interaction,
    projectionTransform,
    isIsometricView,
    hexes,
    renderedHexes,
    terrainLookup,
    hexGrid,
    selectedToken,
    selectedUnitPosition,
    movementAnimationsByUnit,
    orderedTokens,
    hasActiveMovementAnimation,
    isometricTerrainOcclusionInfoByUnit,
    isometricTerrainOcclusionInfosByUnit,
    isometricOcclusionUnitIds,
    combatProjectionValidTargetUnitIds,
    combatRangeLookup,
    isometricSceneItems,
    selectedWeaponMaxRange,
    visibleFiringArcs,
    ...cellInteractions,
    tacticalProjectionFrameSource: tacticalMapProjectionFrame.source,
    tacticalProjectionFrameHexCount: tacticalMapProjectionLookup.size,
    tacticalProjectionMissingHexKeys,
    tacticalMapProjectionLookup,
  };
}
