import { useMemo, useRef } from 'react';

import type { ICombatRangeHex } from '@/types/gameplay';
import type { ITacticalMapProjectionFrame } from '@/utils/gameplay/tacticalMapProjection';

import { viewerKnownTokenPosition } from '@/components/gameplay/fogVisibility';
import { useScreenShake } from '@/hooks/useScreenShake';
import { useSandboxPlacingIn } from '@/lib/sandbox/sandboxPlacing';
import {
  useEndAnimationsWithMap,
  useMovementAnimations,
} from '@/stores/useAnimationQueue';
import { GamePhase, GameSide } from '@/types/gameplay';
import { boardHexes } from '@/utils/gameplay/boardShape';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { buildTacticalMapHexProjectionLookup } from '@/utils/gameplay/tacticalMapProjection';

import type { HexMapDisplayState } from './HexMapDisplay.stateTypes';
import type { HexMapDisplayProps } from './HexMapDisplay.types';

import { useBattleSurface } from '../compactBattle/BattleSurface';
import { useBoardSize } from '../useBoardSize';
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
import { overviewMoverId, overviewHexes, unitFocusHexes } from './unitFocus';
import { useMapInteraction } from './useMapInteraction';

export const ELEVATION_BADGE_MIN_ZOOM = 0.75;

export function useHexMapDisplayState({
  mapId = 'default-map',
  edgeControls = false,
  initialFiringArcs,
  defaultFrameKey,
  size: givenSize,
  tokens: suppliedTokens,
  events = EMPTY_EVENTS,
  selectedHex,
  draftFacing,
  waypoints,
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
  spectator = false,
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
  useEndAnimationsWithMap(mapId);
  const activeAnimations = useMovementAnimations('active');
  const size = useBoardSize(givenSize);
  const hexes = useMemo(() => boardHexes(size), [size]);
  const effectiveHexTerrain = useMemo(
    () =>
      buildEffectiveHexTerrainFromProjectionFrame(
        hexTerrain,
        suppliedTacticalProjectionFrame,
      ),
    [hexTerrain, suppliedTacticalProjectionFrame],
  );
  const terrainLookup = useTerrainLookup(effectiveHexTerrain);
  const compact = useBattleSurface();
  const movingId = compact?.movementActor ?? null;
  // The round battle controls can stay the same size across activations.
  // Refit once when the mover's choices arrive.
  const overviewId = movementRange.length ? overviewMoverId(compact) : null;
  // Down a long board the enemy starts out of sight: with both sides in view a
  // phone would show a thin strip.
  const isLong = size.halfWidth !== undefined && size.radius > size.halfWidth;
  const openingCommand =
    compact?.phone &&
    (compact.serverMode || isLong) &&
    !spectator &&
    !compact.gmTools &&
    !compact.finished &&
    (overviewId ||
      combatState?.phase === GamePhase.Initiative ||
      combatState?.phase === GamePhase.Movement);
  const commandedBy = compact?.commandedBy;
  const cameraFitHexes = useMemo(
    () =>
      overviewHexes(
        suppliedTokens,
        movementRange,
        !!edgeControls,
        overviewId,
        openingCommand ? { side: friendlySide, commandedBy } : undefined,
      ),
    [
      suppliedTokens,
      edgeControls,
      overviewId,
      movementRange,
      openingCommand,
      friendlySide,
      commandedBy,
    ],
  );
  const focusId = compact?.focusedId ?? null;
  const focusSide = spectator ? null : friendlySide;
  const focusHexes = useMemo(
    () =>
      unitFocusHexes(
        suppliedTokens,
        focusId,
        movingId,
        movementRange,
        focusSide,
      ),
    [suppliedTokens, focusId, movingId, movementRange, focusSide],
  );
  // Choosing a hex closes the sandbox's panel: the view stays where it is.
  const placing = !!useSandboxPlacingIn(mapId);
  const holdFrame =
    placing ||
    (compact?.panel === 'details'
      ? compact.serverMode !== 'hosted' || !!compact.finished
      : !!compact?.panel);
  // On resize the new frame must fit a phone's move even with Orders open.
  // Holding the insets prevents menu changes alone from turning the board.
  const boardFrame =
    holdFrame && !(compact?.phone && overviewId) ? 'fixed' : 'adaptive';
  const interaction = useMapInteraction(
    size,
    projectionMode,
    focusHexes.length ? focusHexes : cameraFitHexes,
    { hexes, terrainLookup },
    onInteractionReady,
    {
      framing: focusHexes.length
        ? 'focus'
        : compact || edgeControls
          ? boardFrame
          : 'standard',
      phone: compact?.phone,
      around: compact?.phone && compact.padInPlace,
      focusId: focusHexes.length ? focusId : null,
      defaultFrameKey: defaultFrameKey ?? overviewId,
      trackControls: Boolean(edgeControls || compact),
      holdFitInsets: holdFrame,
      fitActivation: compact?.shooting?.fitKey,
      initialFiringArcs,
      automaticArcs:
        combatState?.phase !== GamePhase.Heat &&
        combatState?.phase !== GamePhase.End,
    },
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
  const hexGrid = useHexGrid(effectiveHexTerrain, hexes, size);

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
  // A hex with nothing on it keeps this projection, and is not drawn again.
  const bareLookup = useMemo(
    () =>
      suppliedTacticalProjectionFrame
        ? undefined
        : buildTacticalMapHexProjectionLookup({
            hexes,
            terrainLookup,
            movementRangeLookup: new Map(),
            combatRangeLookup: new Map(),
          }),
    [hexes, suppliedTacticalProjectionFrame, terrainLookup],
  );
  const tacticalMapProjectionFrame = useMemo<ITacticalMapProjectionFrame>(
    () =>
      suppliedTacticalProjectionFrame ?? {
        source: 'hex-map-derived-fallback',
        lookup: buildTacticalMapHexProjectionLookup({
          hexes,
          terrainLookup,
          movementRangeLookup,
          combatRangeLookup: derivedCombatRangeLookup,
          highlightPathIndexLookup,
          legacyAttackRangeLookup,
          bareLookup,
        }),
        label: 'HexMapDisplay locally derived projection fallback',
      },
    [
      bareLookup,
      derivedCombatRangeLookup,
      hexes,
      highlightPathIndexLookup,
      legacyAttackRangeLookup,
      movementRangeLookup,
      suppliedTacticalProjectionFrame,
      terrainLookup,
    ],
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
  // The list is derived first; the by-unit map below groups that list
  // instead of running a second identical
  // `deriveIsometricTerrainOcclusionInfo` sweep with the same inputs.
  const isometricTerrainOcclusionInfos = useIsometricOcclusionInfos({
    isIsometricView,
    tokens,
    terrainLookup,
    rotationStep: interaction.isometricRotationStep,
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
    isometricTerrainOcclusionInfosByUnit,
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
    hexes,
  });
  const overrideRef = useRef<HTMLDivElement>(null);
  const { svgRef } = interaction;
  // The board on screen takes the taps.
  const losMapRef = useMemo(
    () => ({
      get current() {
        return overrideRef.current ?? svgRef.current;
      },
    }),
    [svgRef],
  );
  const visibleFiringArcs = useSelectedWeaponVisibleFiringArcs({
    hasConfiguredWeaponList,
    operationalWeapons,
  });

  // The hosted and solo planners supply a range or an accepted heading
  // without supplying a full combat state. A raw selection is never a draft.
  const planningMovement = combatState
    ? combatState.phase === GamePhase.Movement
    : Boolean(
        waypoints ||
        draftFacing !== undefined ||
        (edgeControls && movementRange.length),
      );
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
    // The battle composer owns the selected mount's roll and cover. All-weapon
    // badges can disagree with it. Retain the projection for labels and input.
    showCombatBadges: !compact,
    tacticalMapProjectionLookup,
    terrainLookup,
    projectionMode: interaction.projectionMode,
    showLOSOverlay: interaction.showLOSOverlay && !planningMovement,
    losActorId: selectedToken?.unitId ?? null,
    losMapRef,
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
    elevationOrigin: selectedUnitPosition
      ? (terrainLookup.get(coordToKey(selectedUnitPosition))?.elevation ?? 0)
      : undefined,
    planningMovement,
    movementAnimationsByUnit,
    orderedTokens,
    hasActiveMovementAnimation,
    isometricTerrainOcclusionInfosByUnit,
    isometricOcclusionUnitIds,
    combatProjectionValidTargetUnitIds,
    combatRangeLookup,
    isometricSceneItems,
    selectedWeaponMaxRange,
    visibleFiringArcs,
    ...cellInteractions,
    overrideRef,
    tacticalProjectionFrameSource: tacticalMapProjectionFrame.source,
    tacticalProjectionFrameHexCount: tacticalMapProjectionLookup.size,
    tacticalProjectionMissingHexKeys,
    tacticalMapProjectionLookup,
  };
}
