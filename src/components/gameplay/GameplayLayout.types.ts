import type { PhysicalAttackIntent } from '@/components/gameplay/PhysicalAttackPanel';
import type { IGmTacticalInterventionSurface } from '@/components/gameplay/TacticalActionDock';
import type { InteractivePhase } from '@/stores/useGameplayStore';
import type {
  Facing,
  GameSide,
  IBudgetOption,
  IGameSession,
  IHexCoordinate,
  ILocomotionLeg,
  MovementType,
  IMovementRangeHex,
  IPilotSpaSummary,
  TacticalActionHandler,
  IWeaponStatus,
} from '@/types/gameplay';
import type {
  IGameplaySessionIntents,
  IGameplaySessionPort,
} from '@/types/gameplay/GameplaySessionPort';
import type {
  MapMovementKind,
  MapMovementPointLegendState,
} from '@/types/gameplay/MapMovementLegend';
import type { CommandAvailability } from '@/types/gameplay/TacticalCommandInterfaces';
import type { ShellMode } from '@/types/gameplay/TacticalShellInterfaces';

/**
 * Intent-first map surface (tactical-movement-intent-composer, phase 3). Drives
 * the map's Waypoint Layer, pop affordance, and last-waypoint Facing Picker.
 * Inert when the composer is not active for the selected unit.
 */
export interface IntentComposerMapProps {
  /** Per-mode costs and legality, checked on the same visible grid as the map. */
  readonly budgetOptions?: readonly IBudgetOption[];
  readonly previewMode?: MovementType;
  /** `true` when the composer owns the map for the selected unit. */
  readonly composerActive: boolean;
  /** The composed Locomotion Path legs (Waypoint Layer markers + chips). */
  readonly composedLegs: readonly ILocomotionLeg[];
  /** The current last waypoint hex (Facing Picker anchor), or `null`. */
  readonly lastWaypointHex: IHexCoordinate | null;
  readonly finalFacing?: Facing | null;
  /** Pop the final leg (Backspace / last-waypoint-click). */
  readonly onPopLastWaypoint: () => void;
  /** Draft a turn at the unit's current hex or the final waypoint. */
  readonly onFacingSelect: (facing: Facing) => void;
}

/** What one hovered hex adds to the map and the dock (perf P2). */
export interface IGameplayMovementHover {
  readonly movementRange: readonly IMovementRangeHex[];
  readonly hoverMovementInfo: IMovementRangeHex | undefined;
  readonly highlightPath: readonly IHexCoordinate[];
  readonly hoverMpCost: number | undefined;
  readonly hoverUnreachable: boolean;
}

/** Extra commands around a read-only server projection. The normal battle
 * owns the map, draft and all phase controls in every mode. */
/** Whose view it is: a watcher has no side, whatever side the board uses. */
export const viewerSideOf = ({
  shellMode,
  playerSide,
}: {
  readonly shellMode: ShellMode;
  readonly playerSide: GameSide;
}): GameSide | null => (shellMode === 'spectator' ? null : playerSide);

export interface IServerBattleControls {
  readonly mode: 'hosted' | 'campaign';
  /** The player at this screen, where several may share a browser. */
  readonly viewerId?: string;
  /** Who commands a unit of this side that is not this player's to order. */
  readonly commandedBy?: (unitId: string) => string | undefined;
  readonly paused?: boolean;
  /** Stands in the orders' place for somebody who only watches. */
  readonly watching?: React.ReactNode;
  /** Names what a watcher can do in the details; then a button opens them. */
  readonly detailsAction?: React.ReactNode;
  readonly source: IGameplaySessionPort;
  readonly details: React.ReactNode;
  readonly detailsLabel: string;
  readonly onOpponent?: () => void;
  readonly notice?: React.ReactNode;
  readonly melee?: ReturnType<
    typeof import('./serverBattle/useServerMelee').useServerMelee
  >;
  readonly tonnageByUnit: ReadonlyMap<string, number>;
  readonly advance?: import('./TacticalTurnRail').PhaseAdvanceControlProps;
  readonly missingProfile?: boolean;
}

export interface GameplayLayoutProps {
  readonly serverBattle?: IServerBattleControls;
  /** Game session data */
  session: IGameSession;
  /** Phase-specific orders shown above the selected unit on desktop. */
  readonly planningPanel?: React.ReactNode;
  /** Currently selected unit ID */
  selectedUnitId: string | null;
  /** Callback when unit is selected */
  onUnitSelect: (unitId: string | null) => void;
  /**
   * Selects any unit and orders nothing, where `onUnitSelect` may take the tap
   * as a target. The game master's tools on a small screen use it.
   */
  onUnitPick?: (unitId: string | null) => void;
  /** Callback when action is triggered */
  onAction: TacticalActionHandler;
  /** Callback when hex is clicked */
  onHexClick?: (hex: { q: number; r: number }) => void;
  /** Can the player undo? */
  canUndo?: boolean;
  /** Is it the player's turn? */
  isPlayerTurn?: boolean;
  /** Unit weapon data for record sheet */
  unitWeapons?: Record<string, readonly IWeaponStatus[]>;
  /**
   * Display-only tonnage by session unit id for units whose session record
   * omits it; sizes map miniatures only and never reaches a rule.
   */
  readonly unitTonnageFallback?: Readonly<Record<string, number>>;
  /** Max armor values per unit */
  maxArmor?: Record<string, Record<string, number>>;
  /** Max structure values per unit */
  maxStructure?: Record<string, Record<string, number>>;
  /** Pilot names per unit */
  pilotNames?: Record<string, string>;
  /** Heat sinks per unit */
  heatSinks?: Record<string, number>;
  /**
   * Per `add-interactive-combat-core-ui` § 8: SPA projection per
   * unit. Keyed by unit id → list of SPA summaries. Missing key is
   * treated as an empty list (renders "No SPAs" placeholder).
   */
  unitSpas?: Record<string, readonly IPilotSpaSummary[]>;
  /** Interactive mode phase (if in interactive mode) */
  interactivePhase?: InteractivePhase;
  /** Hit chance for current attack setup */
  hitChance?: number | null;
  /** Valid target unit IDs */
  validTargetIds?: readonly string[];
  /** Movement range hexes for map display */
  movementRange?: readonly IMovementRangeHex[];
  hoveredHex?: IHexCoordinate | null;
  hoverMovementInfo?: IMovementRangeHex;
  highlightPath?: readonly IHexCoordinate[];
  hoverMpCost?: number;
  hoverUnreachable?: boolean;
  mpLegend?: MapMovementPointLegendState;
  onMovementModeSelect?: (mode: MapMovementKind) => void;
  onHexHover?: (hex: IHexCoordinate | null) => void;
  /**
   * Hover-derived movement outputs for a hovered hex (perf P2). When given,
   * the layout owns the hovered hex and derives `movementRange`,
   * `hoverMovementInfo`, `highlightPath`, `hoverMpCost` and
   * `hoverUnreachable` from it, so a hover never re-renders the page; the
   * matching props and `onHexHover` are then ignored.
   */
  resolveMovementHover?: (
    hoveredHex: IHexCoordinate | null,
  ) => IGameplayMovementHover;
  /** Intent-first composer map surface (tactical-movement-intent-composer). */
  intentComposer?: IntentComposerMapProps;
  interactiveSession?: IGameplaySessionPort & IGameplaySessionIntents;
  physicalAttackIntent?: PhysicalAttackIntent | null;
  /** Player side controlling this UI (defaults to GameSide.Player). */
  playerSide?: GameSide;
  /**
   * Tactical command shell rendering mode (Wave 7.1 PR-C).
   *
   * Default 'combat' for live play; pass 'replay' from the replay route,
   * 'gm' for referee mode, 'spectator' for a hosted match somebody watches.
   * The watched AI battle renders through `SpectatorView`, not this layout.
   * Shell mode flows into `TacticalCommandShell` and
   * drives mode-aware slot owner selection.
   */
  shellMode?: ShellMode;
  /** Optional GM intervention surface used by the tactical command dock. */
  gmIntervention?: IGmTacticalInterventionSurface;
  /**
   * Surface-wide command refusal (umbrella 19.2). Supplied when the
   * session runs on a transport that can tell the player their view is
   * not shared - today, a P2P match whose peer is gone. ABSENT means
   * ungated: a local battle keeps its pre-19.2 behaviour.
   */
  commandGate?: CommandAvailability;
  /** Optional className for styling */
  className?: string;
}
