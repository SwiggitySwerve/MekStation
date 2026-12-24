/**
 * What one audience of a fogged battle knows, as it travels to a device.
 * Rules: `lib/battle-session/fogView/FogView.RULES.md`.
 */
import type { GameSide } from './GameSessionCoreTypes';
import type { IGameConfig, IGameUnit } from './GameSessionUnitTypes';
import type { Facing, IHexCoordinate } from './HexGridInterfaces';

/** How much is known of an enemy unit, from least to most. */
export const FOG_DETAILS = ['contact', 'identified', 'exact'] as const;
export type FogDetail = (typeof FOG_DETAILS)[number];

/** A side's members share one view; watchers know what every side knows. */
export type FogAudience = GameSide | 'watcher';

export interface IFogContact {
  readonly detail: FogDetail;
  /** In sight now. Otherwise the rest is how it was last seen. */
  readonly seen: boolean;
  readonly turn: number;
  /** Absent once the last hex was seen to be empty. */
  readonly lastKnown?: {
    readonly position: IHexCoordinate;
    readonly facing: Facing;
    /** It was already a wreck when last seen. */
    readonly destroyed?: true;
  };
}

/** Carried by a battle state that is a view, never by the full record. */
export interface IFogViewState {
  readonly contacts: Readonly<Record<string, IFogContact>>;
  /** Whose turn it is. The unit is named only if the audience may know it. */
  readonly activeSide: GameSide | null;
  readonly activeUnitId: string | null;
}

/** Everything a device holds of a fogged battle, as plain JSON. */
export interface IFogView {
  readonly config: IGameConfig;
  readonly createdAt: string;
  readonly roster: Readonly<Record<string, IGameUnit>>;
  /** An `IGameState` whose units are the known ones. */
  readonly state: Readonly<Record<string, unknown>>;
}

/** One change of a view: the value at a path, or its removal. */
export type FogViewChange =
  | { readonly at: readonly string[]; readonly to: unknown }
  | { readonly at: readonly string[]; readonly gone: true };
