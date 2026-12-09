import type { ReactNode } from 'react';

import type {
  IGameEvent,
  IGameState,
  IHexCoordinate,
  IHexTerrain,
  IMovementRangeHex,
  IUnitToken,
  IWeaponStatus,
  MapProjectionMode,
} from '@/types/gameplay';
import type { GameSide } from '@/types/gameplay';
import type { IObjectiveMarker } from '@/types/scenario/ScenarioInterfaces';
import type { ITacticalMapProjectionFrame } from '@/utils/gameplay/tacticalMapProjection';

import type { MapInteractionState } from './useMapInteraction';

export type MapMovementKind = 'walk' | 'run' | 'jump';

export interface MapMovementPointLegendState {
  readonly active: MapMovementKind;
  readonly jumpAvailable: boolean;
  readonly movementMode?: string;
  readonly walkMP?: number;
  readonly runMP?: number;
  readonly jumpMP?: number;
}

/** Opt-in "3D View" toggle shown in the map controls when provided. */
export interface MapView3dToggleState {
  readonly pressed: boolean;
  readonly onToggle: () => void;
}

export interface HexMapDisplayProps {
  mapId?: string;
  radius: number;
  tokens: readonly IUnitToken[];
  events?: readonly IGameEvent[];
  selectedHex: IHexCoordinate | null;
  hexTerrain?: readonly IHexTerrain[];
  movementRange?: readonly IMovementRangeHex[];
  tacticalProjectionFrame?: ITacticalMapProjectionFrame;
  attackRange?: readonly IHexCoordinate[];
  targetUnitId?: string | null;
  unitWeapons?: Record<string, readonly IWeaponStatus[]>;
  selectedWeaponIds?: readonly string[];
  combatState?: IGameState | null;
  friendlySide?: GameSide;
  objectives?: Readonly<Record<string, IObjectiveMarker>>;
  highlightPath?: readonly IHexCoordinate[];
  hoverMpCost?: number;
  hoverUnreachable?: boolean;
  mpLegend?: MapMovementPointLegendState;
  onMovementModeSelect?: (mode: MapMovementKind) => void;
  onHexClick?: (hex: IHexCoordinate) => void;
  onHexHover?: (hex: IHexCoordinate | null) => void;
  onTokenClick?: (unitId: string) => void;
  onTokenDoubleClick?: (unitId: string) => void;
  onInteractionReady?: (state: MapInteractionState) => void;
  svgOverlayChildren?: ReactNode;
  overlayChildren?: ReactNode;
  /**
   * Replaces the SVG board on screen (the opt-in 3D view). The SVG stays
   * mounted but hidden so camera, layer and interaction state survive a
   * toggle back; map controls and overlays still render on top.
   */
  boardOverride?: ReactNode;
  view3dToggle?: MapView3dToggleState;
  projectionMode?: MapProjectionMode;
  showCoordinates?: boolean;
  className?: string;
}
