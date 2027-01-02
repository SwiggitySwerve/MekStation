import React, { createContext, useContext } from 'react';
import { createPortal } from 'react-dom';

import type { AppIconName } from '@/components/ui/AppIcon';
import type {
  CommandAvailability,
  GameSide,
  IBudgetOption,
  IHexCoordinate,
} from '@/types/gameplay';

import type { IServerBattleControls } from '../GameplayLayout.types';
import type { ILabelName } from '../tabletop/labelNames';
import type { IBattleFullscreen } from './useBattleFullscreen';
import type { IBattleShots } from './useBattleShots';

import { useBattleViewer } from '../battleSidesContext';
import { type ISideLook, sideLook } from '../sideLook';

export const PANEL_TITLES = {
  team: 'Team units',
  roster: 'Turn Order',
  messages: 'Battle messages',
  goal: 'Objective',
  unit: 'Unit Details',
  orders: 'Orders',
  checks: 'Piloting rolls',
  map: 'Map',
  menu: 'Battle menu',
  equipment: 'Unit actions',
  volley: 'Shot Details',
  details: 'Battle details',
  log: 'Shooting Results',
  sandbox: 'Sandbox',
} as const;
export type BattlePanel = keyof typeof PANEL_TITLES;
const COMPACT_MAP_GROUPS = ['View', 'Terrain', 'Targeting'] as const;
export type MapSection = (typeof COMPACT_MAP_GROUPS)[number];
/** The map's groups of buttons, in their order. The 3D view has no terrain layers. */
export const mapGroups = (orbit: boolean): readonly MapSection[] =>
  COMPACT_MAP_GROUPS.filter((name) => !orbit || name !== 'Terrain');

export interface IBattleSurface extends IBattleShots {
  /** Only the sides of disclosed map labels, never hidden contacts. */
  readonly mapSides?: ReadonlyMap<string, GameSide>;
  /** Keep a target's map number even when only one of its kind is in the order. */
  readonly mapLabels?: ReadonlyMap<string, ILabelName>;
  readonly desktop?: boolean;
  /** A live phone or short landscape board keeps secondary actions off the map. */
  readonly phone?: boolean;
  readonly tools?: HTMLElement | null;
  readonly equipment?: HTMLElement | null;
  /** On a phone: an order of the moment beside the unit, outside the menu. */
  readonly shortcut?: HTMLElement | null;
  readonly shotDetails?: HTMLElement | null;
  readonly dismissPanel?: () => void;
  /** A dialog replacing the panel returns focus to the original trigger. */
  readonly panelOpener?: React.RefObject<HTMLButtonElement | null>;
  readonly showPanel?: (panel: BattlePanel, opener: HTMLButtonElement) => void;
  /** The native log owns focus while open. Only its corner view folds the HUD. */
  readonly historyOpen?: 'corner' | 'drawer';
  /** The game master corrects units here instead of playing them. */
  readonly gmTools?: boolean;
  readonly gmAdvanceIcon?: AppIconName;
  /** A playable attack list owns melee choices and forecasts on the board. */
  readonly melee?: boolean;
  /** A hosted correction temporarily replaces the player's order controls. */
  readonly setCorrecting?: (editing: boolean) => void;
  /** Only while the position editor is visible. */
  readonly correctionHex?: IHexCoordinate | null;
  readonly markCorrectionHex?: (hex: IHexCoordinate | null) => void;
  readonly correctHex?: React.RefObject<((hex: IHexCoordinate) => void) | null>;
  readonly spectating?: boolean;
  readonly commandedBy?: IServerBattleControls['commandedBy'];
  readonly serverMode?: IServerBattleControls['mode'];
  readonly finished?: boolean;
  readonly sideNames?: IServerBattleControls['sideNames'];
  readonly commandGate?: CommandAvailability;
  readonly fullscreen?: IBattleFullscreen;
  /** The directional pad has its place on the map, even when folded. */
  readonly padInPlace?: boolean;
  /** The directional pad is open. */
  readonly turning?: boolean;
  readonly toggleTurning?: () => void;
  /** The editable forecast on the board already describes Lock In. */
  readonly directSummaryId?: string;
  /** The unit Hold keeps in place, while that button stands on the board. */
  readonly holdFor?: string;
  readonly checks?: HTMLElement | null;
  /** The route price the player can already see next to Lock In. */
  readonly visibleMoveBudget?: Pick<IBudgetOption, 'mode' | 'ledgerMp'>;
  readonly posture?: HTMLElement | null;
  /** Beside the unit's name, in view in every phase. */
  readonly systems?: HTMLElement | null;
  /** An order's question stands there; the panel it came from makes room. */
  readonly setAsking?: (asking: boolean) => void;
  /** An aircraft order covers the equipment panel without closing it. */
  readonly airOrderOpen?: boolean;
  readonly setAirOrderOpen?: (open: boolean) => void;
  /** Undefined when Strafe is closed. An empty plan still owns the sights. */
  readonly strafeTargets?: ReadonlySet<string>;
  readonly markStrafeTargets?: (ids: ReadonlySet<string> | undefined) => void;
  /** The panel the player opened. */
  readonly panel: BattlePanel | null;
  /** The speeds and postures stand beside the pad for the whole move. */
  readonly standing?: boolean;
  /** A team request sent from Match Details continues on the board. */
  readonly dismissDetails?: (() => void) | undefined;
  readonly hud: React.ReactNode;
  readonly map: HTMLElement | null;
  readonly mapSection?: MapSection;
  readonly facing: HTMLElement | null;
  readonly menu: HTMLElement | null;
  readonly commit: HTMLElement | null;
  readonly inspect: (id: string) => void;
  readonly activeId: string | null;
  readonly pending?: readonly string[];
  readonly focusedId: string | null;
  readonly movementActor: string | null;
  readonly canFocus: (id: string) => boolean;
  readonly focusUnit: (id: string) => void;
}
// The tools heading switches between the selected unit and the battle.
// With no selection the command deck supplies its single selection hint.
export const GmOrderScope = React.createContext<'unit' | 'battle' | null>(null);

// The phone keeps the staged attack above the orders scroll area.
export const ForecastHeading = createContext<HTMLElement | null>(null);

export const BattleSurface = createContext<IBattleSurface | null>(null);
export const useBattleSurface = (): IBattleSurface | null =>
  useContext(BattleSurface);

export function useMapSideLook(): (unitId: string) => ISideLook | undefined {
  const sides = useBattleSurface()?.mapSides;
  const viewer = useBattleViewer();
  return (unitId: string) => {
    const side = sides?.get(unitId);
    return side && sideLook(side, viewer);
  };
}

/** Retain camera, projection and command context when controls move off the map. */
export function BattleOutlet({
  into,
  children,
}: {
  readonly into:
    | 'map'
    | 'tools'
    | 'equipment'
    | 'shortcut'
    | 'shotDetails'
    | 'facing'
    | 'menu'
    | 'commit'
    | 'checks'
    | 'posture'
    | 'systems';
  readonly children: React.ReactNode;
}): React.ReactNode {
  const surface = useBattleSurface();
  // Each layout moves only the controls it has a home for. A missing host
  // during the first render must not mount a second copy in the old position.
  if (!surface) return children;
  const host = surface[into];
  if (into === 'checks' && !host) return children;
  return host ? createPortal(children, host) : null;
}
