import type { ReactNode, Ref } from 'react';

import type { IMovementBandCell } from '@/lib/battle-session/planning/movementBands';
import type {
  Facing,
  IEnvironmentalConditions,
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
import type {
  MapMovementKind,
  MapMovementPointLegendState,
} from '@/types/gameplay/MapMovementLegend';
import type { IBattleMission } from '@/types/scenario/BattleMission';
import type { IObjectiveMarker } from '@/types/scenario/ScenarioInterfaces';
import type { IBoardSize } from '@/utils/gameplay/boardShape';
import type { ITacticalMapProjectionFrame } from '@/utils/gameplay/tacticalMapProjection';

import type { IMovementUsed } from '../overlays/waypointBadge';
import type { WaypointLayerProps } from '../overlays/WaypointLayer';
import type { IMovementTrace } from '../turnSequence/movementTraceModel';
import type { IOverlayLayerAvailability } from './HexMapDisplay.optionalLayers';
import type { MapInteractionState } from './useMapInteraction';
import type {
  IMapMenuRequest,
  MapMenuTriggerProps,
  MapPick,
} from './useMapMenuTrigger';
import type { IBoardCursor } from './useTabletopCursor';

/** Opt-in "3D View" toggle shown in the map controls when provided. */
export interface MapView3dToggleState {
  readonly zoomBy?: (factor: number) => void;
  readonly pressed: boolean;
  readonly onToggle: () => void;
  /** The toggle button, so the host can move focus to it. */
  readonly buttonRef?: Ref<HTMLButtonElement>;
}

/** What the board knows that an override board needs to match it. */
export interface MapBoardOverrideContext {
  /**
   * Units the SVG board rings as valid targets from the combat projection
   * (`combatProjectionValidTargetUnitIds`); undefined when the projection is
   * off and each token's own flag applies.
   */
  readonly validTargetUnitIds: ReadonlySet<string> | undefined;
  /**
   * The marks of this board that the other one does not draw itself, to be
   * shown in its own camera (`OrbitProjectionContext`). The covered board leaves
   * them out meanwhile.
   */
  readonly marks: ReactNode;
  /** The keyboard cursor over the hexes. */
  readonly cursor: IBoardCursor;
  /** Take the pointer: this board marks the hex under it and tells the page. */
  readonly onHexHover: (hex: IHexCoordinate | null) => void;
  readonly onHexClick: (hex: IHexCoordinate) => void;
  /** Opens the orders menu, for the element the other board fills. */
  readonly menuTrigger: MapMenuTriggerProps;
  /** The other board tells here what lies under a point. */
  readonly pickRef: React.RefObject<MapPick | null>;
}

export interface HexMapDisplayProps {
  mapId?: string;
  size: IBoardSize;
  tokens: readonly IUnitToken[];
  events?: readonly IGameEvent[];
  selectedHex: IHexCoordinate | null;
  /** Composed heading, including pivots in place. Hosted previews supply it only for accepted orders. */
  draftFacing?: Facing;
  /** Starting choice only. Subsequent layer changes belong to the player. */
  initialFiringArcs?: boolean;
  hexTerrain?: readonly IHexTerrain[];
  movementRange?: readonly IMovementRangeHex[];
  tacticalProjectionFrame?: ITacticalMapProjectionFrame;
  attackRange?: readonly IHexCoordinate[];
  targetUnitId?: string | null;
  unitWeapons?: Record<string, readonly IWeaponStatus[]>;
  selectedWeaponIds?: readonly string[];
  combatState?: IGameState | null;
  optionalRules?: readonly string[];
  environmentalConditions?: IEnvironmentalConditions;
  friendlySide?: GameSide;
  /** With no controlling seat, name the sides neutrally and let the camera follow either. */
  spectator?: boolean;
  objectives?: Readonly<Record<string, IObjectiveMarker>>;
  /** The battle's mission: its exit edge is marked on the board. */
  mission?: IBattleMission;
  highlightPath?: readonly IHexCoordinate[];
  hoverMpCost?: number;
  hoverUnreachable?: boolean;
  mpLegend?: MapMovementPointLegendState;
  onMovementModeSelect?: (mode: MapMovementKind) => void;
  onHexClick?: (hex: IHexCoordinate) => void;
  onHexHover?: (hex: IHexCoordinate | null) => void;
  onTokenClick?: (unitId: string) => void;
  onTokenDoubleClick?: (unitId: string) => void;
  /** Replaces the browser's menu on a hex or unit with the host's orders. */
  onMapMenu?: (request: IMapMenuRequest) => void;
  onInteractionReady?: (state: MapInteractionState) => void;
  svgOverlayChildren?: ReactNode;
  /** Effects above the figures but beneath names and heading markers. */
  effectSvgChildren?: ReactNode;
  /** Draft waypoints share space with unit names. */
  waypoints?: Omit<WaypointLayerProps, 'zoom'>;
  /** Drawn routes whose backwards marks the unit names keep clear of. */
  movementTraces?: readonly IMovementTrace[];
  /**
   * The cells of the MovementBands in svgOverlayChildren. Unit names then
   * keep off its marks in the same render.
   */
  movementBands?: readonly IMovementBandCell[];
  /** SVG drawn in the map group above units, effects and heading plates. */
  foregroundSvgChildren?: ReactNode;
  /**
   * Opt-in: foregroundSvgChildren read the drawn name plates, models and HUD
   * controls (TabletopFootprintsContext) outside shooting too.
   */
  foregroundFootprints?: boolean;
  overlayChildren?: ReactNode;
  /**
   * Replaces the SVG board on screen (the opt-in 3D view). The SVG stays
   * mounted but hidden so camera, layer and interaction state survive a
   * toggle back. While it is set, the map controls that act only on the
   * hidden SVG board (zoom, reset, projection, layer toggles) are hidden and
   * the SVG's SMIL animations are paused.
   */
  boardOverride?: (context: MapBoardOverrideContext) => ReactNode;
  /** Refit an untouched camera when a new order changes the visible map area. */
  defaultFrameKey?: string | null;
  /** What an earlier move of this turn used of every price on the map. */
  movementUsed?: IMovementUsed;
  /** Replay and guide boards only need the camera. The guide puts its key in View. */
  edgeControls?: boolean | 'camera' | 'guided';
  view3dToggle?: MapView3dToggleState;
  projectionMode?: MapProjectionMode;
  showCoordinates?: boolean;
  className?: string;
}

export interface MapControlsProps {
  readonly layerAvailability?: IOverlayLayerAvailability;
  readonly edgeControls?: HexMapDisplayProps['edgeControls'];
  readonly viewKey?: ReactNode;
  readonly interaction: MapInteractionState;
  readonly showDetails: boolean;
  readonly onToggleDetails: () => void;
  readonly view3dToggle?: MapView3dToggleState;
  /**
   * Another board (Orbit) replaces the SVG board on screen. It shares the
   * targeting layers; besides those, only the Orbit toggle, a hint and a way
   * back to Tabletop render, as the other controls act on the hidden board.
   */
  readonly boardOverridden?: boolean;
}
