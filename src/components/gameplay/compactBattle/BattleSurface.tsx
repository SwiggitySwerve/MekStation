import React, { createContext, useContext } from 'react';
import { createPortal } from 'react-dom';

import type { CommandAvailability, IBudgetOption } from '@/types/gameplay';

import type { IServerBattleControls } from '../GameplayLayout.types';
import type { IBattleFullscreen } from './useBattleFullscreen';
import type { IBattleShots } from './useBattleShots';

export const PANEL_TITLES = {
  team: 'Team units',
  roster: 'Turn order',
  unit: 'Unit Details',
  orders: 'Orders',
  checks: 'Piloting rolls',
  map: 'Map',
  menu: 'Battle menu',
  details: 'Battle details',
  log: 'Shooting Results',
} as const;
export type BattlePanel = keyof typeof PANEL_TITLES;
export const COMPACT_MAP_GROUPS = ['View', 'Terrain', 'Targeting'] as const;
export type MapSection = (typeof COMPACT_MAP_GROUPS)[number];

export interface IBattleSurface extends IBattleShots {
  readonly desktop?: boolean;
  readonly historyOpen?: boolean;
  /** The game master corrects units here instead of playing them. */
  readonly gmTools?: boolean;
  readonly spectating?: boolean;
  readonly serverMode?: IServerBattleControls['mode'];
  readonly finished?: {
    readonly sideNames?: IServerBattleControls['sideNames'];
  };
  readonly commandGate?: CommandAvailability;
  readonly fullscreen?: IBattleFullscreen;
  readonly turning?: boolean;
  readonly toggleTurning?: () => void;
  /** The editable forecast on the board already describes Lock In. */
  readonly directSummaryId?: string;
  /** The unit Hold keeps in place, while that button stands on the board. */
  readonly holdFor?: string;
  readonly feedback?: HTMLElement | null;
  readonly checks?: HTMLElement | null;
  /** Below what the service says, so neither notice covers the other. */
  readonly news?: HTMLElement | null;
  /** The route price the player can already see next to Lock In. */
  readonly visibleMoveBudget?: Pick<IBudgetOption, 'mode' | 'ledgerMp'>;
  readonly posture?: HTMLElement | null;
  readonly actions?: HTMLElement | null;
  /** Beside the unit's name, in view in every phase. */
  readonly systems?: HTMLElement | null;
  /** An order's question stands there; the panel it came from makes room. */
  readonly setAsking?: (asking: boolean) => void;
  readonly ledger?: HTMLElement | null;
  readonly legend?: HTMLElement | null;
  /** Beside the player's own side: what the marks on the hexes stand for. */
  readonly marks?: HTMLElement | null;
  readonly setMarks?: (host: HTMLDivElement | null) => void;
  readonly panel: BattlePanel | null;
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
  readonly focusedId: string | null;
  readonly movementActor: string | null;
  readonly canFocus: (id: string) => boolean;
  readonly focusUnit: (id: string) => void;
}
export const BattleSurface = createContext<IBattleSurface | null>(null);
export const useBattleSurface = (): IBattleSurface | null =>
  useContext(BattleSurface);

/** Retain camera, projection and command context when controls move off the map. */
export function BattleOutlet({
  into,
  children,
}: {
  readonly into:
    | 'map'
    | 'facing'
    | 'menu'
    | 'commit'
    | 'feedback'
    | 'checks'
    | 'news'
    | 'posture'
    | 'actions'
    | 'systems'
    | 'ledger'
    | 'legend'
    | 'marks';
  readonly children: React.ReactNode;
}): React.ReactNode {
  const surface = useBattleSurface();
  // Each layout moves only the controls it has a home for. A missing host
  // during the first render must not mount a second copy in the old position.
  if (!surface || (!surface.movementActor && into === 'actions'))
    return children;
  const host = surface[into];
  // Declined moves also need a visible notice when Orders is closed.
  if ((into === 'feedback' || into === 'checks') && !host) return children;
  return host ? createPortal(children, host) : null;
}
