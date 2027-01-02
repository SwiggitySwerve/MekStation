import type { IMovementBandCell } from '@/lib/battle-session/planning/movementBands';
import type { SiteClimate } from '@/types/battlefield/SiteProfile';
import type {
  GameSide,
  IHexCoordinate,
  IHexTerrain,
  IUnitToken,
  MapIsometricRotationStep,
} from '@/types/gameplay';
import type { IFogViewState } from '@/types/gameplay/FogView';

import type { MapPick } from '../HexMapDisplay/useMapMenuTrigger';
import type { IMovementTrace } from '../turnSequence/movementTraceModel';

/** The actions of the 3D camera; `centerOn` and `panBy` as on the Tabletop. */
export interface IOrbitCamera {
  readonly zoomBy: (factor: number) => void;
  /** Carries the board along by so many pixels. */
  readonly panBy: (dx: number, dy: number) => void;
  readonly centerOn: (hex: IHexCoordinate) => void;
  /** Centres on a hex that is outside the picture or close to its edge. */
  readonly reveal: (hex: IHexCoordinate) => void;
}

/**
 * Board inputs shared with `HexMapDisplay`: the same radius, terrain, tokens
 * and handlers the SVG board receives from `GameplayMapPanel`.
 */
export interface BattleView3DBoardProps {
  /** The mounted camera, for the buttons, the keys and whoever shows a hex. */
  readonly cameraRef?: React.Ref<IOrbitCamera>;
  /** Frame the opening formation between phone controls. */
  readonly fitFormation?: boolean;
  readonly viewerSide?: GameSide | null;
  readonly radius: number;
  readonly hexTerrain: readonly IHexTerrain[];
  readonly tokens: readonly IUnitToken[];
  readonly onHexClick?: (hex: IHexCoordinate) => void;
  readonly onHexHover?: (hex: IHexCoordinate | null) => void;
  readonly onTokenClick?: (unitId: string) => void;
  readonly onTokenDoubleClick?: (unitId: string) => void;
  /**
   * The SVG board's combat-projection target set (HexMapDisplay's
   * `combatProjectionValidTargetUnitIds`); absent means each token's own
   * `isValidTarget` applies, as on the SVG board.
   */
  readonly validTargetUnitIds?: ReadonlySet<string>;
  /**
   * Visible movement routes (`visibleMovementTraces`), drawn on the hex tops
   * in their side colour; a draft route is pending and animates.
   */
  readonly traces?: readonly IMovementTrace[];
  /** First plotted destination, independent of the path under the pointer. */
  readonly firstWaypoint?: IHexCoordinate;
  /**
   * The selected unit's classified movement bands (`movementBands`), drawn as
   * mode tints with walk / run and evasion contours. Absent draws none.
   */
  readonly movementBands?: readonly IMovementBandCell[];
  /** The Tabletop's own marks, drawn over the picture in its camera. */
  readonly marks?: React.ReactNode;
  /** Filled with what lies under a point of the picture. */
  readonly pickRef?: React.Ref<MapPick>;
  /** What the player knows in a battle with hidden information. */
  readonly fogView?: IFogViewState;
  /** Gives the sky. Absent: temperate. */
  readonly climate?: SiteClimate;
}

/** Props of the lazily loaded WebGL scene. */
export interface BattleView3DSceneProps extends BattleView3DBoardProps {
  readonly headingStep: MapIsometricRotationStep;
  readonly reducedMotion: boolean;
  readonly onHeadingChange: (step: MapIsometricRotationStep) => void;
  /** Called after each rendered frame with the running frame count. */
  readonly onFrame: (frameCount: number) => void;
  readonly onContextLost: () => void;
}

/** Screen-space probe exposed only in E2E mode for canvas picking tests. */
export interface IBattleView3DE2EProbe {
  readonly frameCount: () => number;
  readonly renderer: string;
  /** ID on the actual submitted paint mesh. Empty for procedural contacts. */
  readonly miniatureId: (unitId: string) => string | null;
  readonly stats: () => { readonly calls: number; readonly triangles: number };
  readonly projectUnit: (
    unitId: string,
  ) => { readonly x: number; readonly y: number } | null;
  readonly projectHex: (
    q: number,
    r: number,
  ) => { readonly x: number; readonly y: number } | null;
  /** The hex's centre at the height `projectUnit` draws the unit's token. */
  readonly projectHexAtUnitHeight: (
    q: number,
    r: number,
    unitId: string,
  ) => { readonly x: number; readonly y: number } | null;
  /** The hex a click at this client point reaches, or null (unit, off-board). */
  readonly pickHex: (
    x: number,
    y: number,
  ) => { readonly q: number; readonly r: number } | null;
  /** A ground point beside the unit, inside its pick volume. */
  readonly projectNearUnit: (
    unitId: string,
  ) => { readonly x: number; readonly y: number } | null;
  /** The hex the 3D token is drawn on. */
  readonly unitHex: (
    unitId: string,
  ) => { readonly q: number; readonly r: number } | null;
  readonly rings: (unitId: string) => {
    readonly selection: string | null;
    readonly target: 'active' | 'secondary' | null;
  } | null;
}

declare global {
  interface Window {
    __MEKSTATION_BATTLE_VIEW_3D__?: IBattleView3DE2EProbe;
  }
}
