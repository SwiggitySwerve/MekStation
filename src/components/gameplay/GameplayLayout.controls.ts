import { useCallback, useState } from 'react';

import type { IUnitToken } from '@/types/gameplay';

import { pixelToHex } from '@/constants/hexMap';
import { useCameraControls } from '@/hooks/useCameraControls';
import { useGameplayHotkeys } from '@/hooks/useGameplayHotkeys';

import type { BattleView3dMode } from './BattleView3D';
import type { MapInteractionState } from './HexMapDisplay/useMapInteraction';

import { useBattleView3dMode } from './BattleView3D';
import { viewerKnownTokenPosition } from './fogVisibility';
import { noopInteraction } from './GameplayLayout.sections';

interface UseGameplayLayoutControlsParams {
  /**
   * Map tokens: the camera centres on a unit's known hex (its ghost for a
   * last-known contact) and never on a withheld contact.
   */
  readonly tokens: readonly IUnitToken[];
  readonly selectedUnitId: string | null;
  readonly mapInteraction: MapInteractionState | null;
  readonly onUnitSelect: (unitId: string | null) => void;
  readonly onHexClick?: (hex: { q: number; r: number }) => void;
}

export interface GameplayLayoutControls {
  readonly camera: ReturnType<typeof useCameraControls>;
  /** Opt-in 3D view state; while active the SVG board is hidden. */
  readonly view3d: BattleView3dMode;
  readonly minimapVisible: boolean;
  readonly helpOpen: boolean;
  readonly handleTokenClick: (unitId: string) => void;
  readonly handleTokenDoubleClick: (unitId: string) => void;
  readonly handleHexClick: (hex: { q: number; r: number }) => void;
  readonly handleMinimapCenterAt: (world: { x: number; y: number }) => void;
  readonly handleMinimapDragPan: (worldDelta: { x: number; y: number }) => void;
  readonly handleCloseHelp: () => void;
}

export function useGameplayLayoutControls({
  tokens,
  selectedUnitId,
  mapInteraction,
  onUnitSelect,
  onHexClick,
}: UseGameplayLayoutControlsParams): GameplayLayoutControls {
  const [minimapVisible, setMinimapVisible] = useState<boolean>(true);
  const [helpOpen, setHelpOpen] = useState<boolean>(false);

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
    () => setMinimapVisible((visible) => !visible),
    [],
  );
  const handleToggleHelp = useCallback(
    () => setHelpOpen((visible) => !visible),
    [],
  );
  const handleEscape = useCallback(() => setHelpOpen(false), []);
  const handleCloseHelp = useCallback(() => setHelpOpen(false), []);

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
  const handleTokenDoubleClick = useCallback(
    (unitId: string) => {
      const token = tokens.find((candidate) => candidate.unitId === unitId);
      if (!token) return;
      onUnitSelect(unitId);
      if (!svgBoardVisible) return;
      const knownHex = viewerKnownTokenPosition(token);
      if (!knownHex) return;
      mapInteraction?.centerOn(knownHex, {
        animate: true,
        bumpLowZoom: true,
      });
    },
    [tokens, onUnitSelect, mapInteraction, svgBoardVisible],
  );
  const selectedToken = tokens.find((token) => token.unitId === selectedUnitId);

  useGameplayHotkeys({
    camera,
    selectedUnitHex: viewerKnownTokenPosition(selectedToken),
    onToggleMinimap: handleToggleMinimap,
    onToggleArcs: toggleArcs,
    onToggleLOS: toggleLOS,
    onToggleHelp: handleToggleHelp,
    onEscape: handleEscape,
    modalOpen: helpOpen,
    enabled: mapInteraction !== null,
    boardHotkeysEnabled: svgBoardVisible,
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
    view3d,
    minimapVisible,
    helpOpen,
    handleTokenClick,
    handleTokenDoubleClick,
    handleHexClick,
    handleMinimapCenterAt,
    handleMinimapDragPan,
    handleCloseHelp,
  };
}
