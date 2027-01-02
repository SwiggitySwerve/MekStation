import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { IUnitToken } from '@/types/gameplay';

import { pixelToHex } from '@/constants/hexMap';
import { useCameraControls } from '@/hooks/useCameraControls';
import { useGameplayHotkeys } from '@/hooks/useGameplayHotkeys';

import type { IArrivalPick } from './ArrivalOrders';
import type { BattleView3dMode } from './BattleView3D';
import type { IBattleLayoutToggle } from './compactBattle/BattleLayoutToggle';
import type { MapInteractionState } from './HexMapDisplay/useMapInteraction';

import { useBattleView3dMode } from './BattleView3D';
import { viewerKnownTokenPosition } from './fogVisibility';
import { noopInteraction } from './GameplayLayout.sections';

const MAP_ACTIONS = [
  'panBy',
  'zoomBy',
  'centerOn',
  'setShowFiringArcOverlay',
  'setShowLOSOverlay',
] as const satisfies readonly (keyof MapInteractionState)[];

/** What the page asks of the map. The camera itself stays with the map. */
export type MapActions = Pick<
  MapInteractionState,
  (typeof MAP_ACTIONS)[number]
>;

/**
 * The map's actions, null until it is ready. The map reports each camera
 * change, and the page holds the map: it draws again only for a new action.
 */
export function useMapActions(): readonly [
  MapActions | null,
  (interaction: MapInteractionState) => void,
] {
  const [actions, setActions] = useState<MapActions | null>(null);
  const held = useRef(actions);
  const report = useCallback((next: MapInteractionState) => {
    const last = held.current;
    if (last && MAP_ACTIONS.every((key) => last[key] === next[key])) return;
    held.current = next;
    setActions(next);
  }, []);
  return [actions, report];
}

interface UseGameplayLayoutControlsParams {
  /** Units the player may pick to act, where the turn does not name one. */
  readonly choices?: readonly string[];
  readonly battleLayout?: IBattleLayoutToggle;
  readonly arrival?: IArrivalPick;
  readonly compact?: boolean;
  /**
   * Map tokens: the camera centres on a unit's known hex (its ghost for a
   * last-known contact) and never on a withheld contact.
   */
  readonly tokens: readonly IUnitToken[];
  readonly selectedUnitId: string | null;
  readonly mapInteraction: MapActions | null;
  readonly onUnitSelect: (unitId: string | null) => void;
  readonly onHexClick?: (hex: { q: number; r: number }) => void;
}

export interface GameplayLayoutControls {
  readonly battleLayout?: IBattleLayoutToggle;
  readonly camera: ReturnType<typeof useCameraControls>;
  /** Opt-in 3D view state; while active the SVG board is hidden. */
  readonly view3d: BattleView3dMode;
  readonly orbitZoom?: React.RefObject<((factor: number) => void) | null>;
  /** Where the player's reinforcements are to arrive. */
  readonly arrival?: IArrivalPick;
  /** Units `centerOnUnit` can show; none before the map is ready or in 3D. */
  readonly locatedUnitIds: ReadonlySet<string>;
  /** Centers the map on the hex the viewer knows this unit at. */
  readonly centerOnUnit: (unitId: string) => void;
  readonly minimapVisible: boolean;
  readonly handleToggleMinimap: () => void;
  readonly helpOpen: boolean;
  /** A tap picks this unit to act, instead of opening its sheet. */
  readonly picksActor: (unitId: string) => boolean;
  readonly handleTokenClick: (unitId: string) => void;
  readonly handleTokenDoubleClick: (unitId: string) => void;
  readonly handleHexClick: (hex: { q: number; r: number }) => void;
  readonly handleMinimapCenterAt: (world: { x: number; y: number }) => void;
  readonly handleMinimapDragPan: (worldDelta: { x: number; y: number }) => void;
  readonly handleToggleHelp: () => void;
  readonly handleCloseHelp: () => void;
}

export function useGameplayLayoutControls({
  compact = false,
  battleLayout,
  arrival,
  choices,
  tokens,
  selectedUnitId,
  mapInteraction,
  onUnitSelect,
  onHexClick,
}: UseGameplayLayoutControlsParams): GameplayLayoutControls {
  // Share one toggle for keyboard and button, with an independent preference
  // for each layout so rotating a tablet never enables an unwanted overlay.
  const mode = compact ? 'compact' : 'battle';
  const [minimap, setMinimap] = useState({ compact: false, battle: false });
  const minimapVisible = minimap[mode];
  const [helpOpen, setHelpOpen] = useState<boolean>(false);

  const orbitZoom = useRef<((factor: number) => void) | null>(null);
  const orbit = useMemo(
    () => ({
      ...noopInteraction,
      zoomBy: (factor: number) => orbitZoom.current?.(factor),
    }),
    [],
  );
  const orbitCamera = useCameraControls(orbit);
  const camera = useCameraControls(mapInteraction ?? noopInteraction);
  const view3d = useBattleView3dMode();
  // While 3D replaces the SVG board, its camera is hidden: nothing may pan,
  // zoom or recentre it out of sight.
  const svgBoardVisible = !view3d.active;
  const toggleArcs = useCallback(() => {
    mapInteraction?.setShowFiringArcOverlay((visible) => !visible);
  }, [mapInteraction]);
  const toggleLOS = useCallback(() => {
    mapInteraction?.setShowLOSOverlay((visible) => !visible);
  }, [mapInteraction]);
  const handleToggleMinimap = useCallback(
    () => setMinimap((current) => ({ ...current, [mode]: !current[mode] })),
    [mode],
  );
  const handleToggleHelp = useCallback(
    () => setHelpOpen((visible) => !visible),
    [],
  );
  const handleCloseHelp = useCallback(() => setHelpOpen(false), []);

  const picksActor = useCallback(
    (unitId: string) =>
      unitId !== selectedUnitId && choices?.includes(unitId) === true,
    [choices, selectedUnitId],
  );
  const handleTokenClick = useCallback(
    (unitId: string) => {
      onUnitSelect(unitId === selectedUnitId ? null : unitId);
    },
    [selectedUnitId, onUnitSelect],
  );
  const handleHexClick = useCallback(
    (hex: { q: number; r: number }) => {
      onHexClick?.(hex);
    },
    [onHexClick],
  );
  const canCenter = svgBoardVisible && mapInteraction !== null;
  const knownHexes = useMemo(
    () =>
      new Map(
        canCenter
          ? tokens.flatMap((token) => {
              const hex = viewerKnownTokenPosition(token);
              return hex ? [[token.unitId, hex] as const] : [];
            })
          : [],
      ),
    [tokens, canCenter],
  );
  const locatedUnitIds = useMemo(
    () => new Set(knownHexes.keys()),
    [knownHexes],
  );
  // A stable callback: the event log renders again when it changes.
  const board = useRef({ knownHexes, mapInteraction });
  board.current = { knownHexes, mapInteraction };
  const centerOnUnit = useCallback((unitId: string) => {
    const hex = board.current.knownHexes.get(unitId);
    if (hex)
      board.current.mapInteraction?.centerOn(hex, {
        animate: true,
        bumpLowZoom: true,
      });
  }, []);
  // The edge where a reinforcement arrives is often out of view or covered.
  const picking = arrival?.picking;
  const arrivalHexes = useRef(picking?.hexes);
  // A pick from outside is made on the map as the player sees it.
  arrivalHexes.current = picking?.outside ? undefined : picking?.hexes;
  useEffect(() => {
    const hexes = [...(arrivalHexes.current ?? [])].sort((a, b) => a.q - b.q);
    const middle = hexes[Math.floor(hexes.length / 2)];
    if (middle && canCenter)
      board.current.mapInteraction?.centerOn(middle, {
        animate: true,
        bumpLowZoom: false,
      });
  }, [picking?.unitId, canCenter]);
  const show = picking?.show;
  useEffect(() => {
    if (show && canCenter)
      board.current.mapInteraction?.centerOn(show, {
        animate: true,
        bumpLowZoom: false,
      });
  }, [show, canCenter]);
  const handleTokenDoubleClick = useCallback(
    (unitId: string) => {
      if (!tokens.some((candidate) => candidate.unitId === unitId)) return;
      onUnitSelect(unitId);
      centerOnUnit(unitId);
    },
    [tokens, onUnitSelect, centerOnUnit],
  );
  const selectedToken = tokens.find((token) => token.unitId === selectedUnitId);

  useGameplayHotkeys({
    camera,
    selectedUnitHex: viewerKnownTokenPosition(selectedToken),
    onToggleMinimap: handleToggleMinimap,
    onToggleArcs: toggleArcs,
    onToggleLOS: toggleLOS,
    onToggleHelp: handleToggleHelp,
    onEscape: handleCloseHelp,
    modalOpen: helpOpen,
    enabled: mapInteraction !== null,
    boardHotkeysEnabled: svgBoardVisible,
    orbit: view3d.active ? orbitCamera : undefined,
  });

  const handleMinimapCenterAt = useCallback(
    (world: { x: number; y: number }) => {
      camera.centerOn(pixelToHex(world.x, world.y));
    },
    [camera],
  );
  const handleMinimapDragPan = useCallback(
    (worldDelta: { x: number; y: number }) => {
      camera.panBy(-worldDelta.x, -worldDelta.y);
    },
    [camera],
  );

  return {
    camera,
    arrival,
    battleLayout,
    view3d,
    orbitZoom,
    locatedUnitIds,
    centerOnUnit,
    minimapVisible,
    handleToggleMinimap,
    helpOpen,
    picksActor,
    handleTokenClick,
    handleTokenDoubleClick,
    handleHexClick,
    handleMinimapCenterAt,
    handleMinimapDragPan,
    handleCloseHelp,
    handleToggleHelp,
  };
}
