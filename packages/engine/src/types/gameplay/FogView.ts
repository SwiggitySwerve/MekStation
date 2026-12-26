/**
 * What one audience of a fogged battle knows, as it travels to a device.
 * Rules: `lib/battle-session/fogView/FogView.RULES.md`.
 */
import type { GameSide } from './GameSessionCoreTypes';
import type { IGameCreatedPayload } from './GameSessionLifecycleEvents';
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
  /** Out of sight, its place is the word of the game master. */
  readonly told?: true;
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
  /** What everybody may know of the opening: its rules and its map. */
  readonly opening: Omit<Partial<IGameCreatedPayload>, 'config' | 'units'>;
  readonly roster: Readonly<Record<string, IGameUnit>>;
  /** An `IGameState` whose units are the known ones. */
  readonly state: Readonly<Record<string, unknown>>;
}

/** One change of a view: the value at a path, or its removal. */
export type FogViewChange =
  | { readonly at: readonly string[]; readonly to: unknown }
  | { readonly at: readonly string[]; readonly gone: true };

/** The type of the one event a device is sent for a recorded event. */
export const FOG_FRAME_TYPE = 'fog_view_updated';

export interface IFogFramePayload {
  readonly changes: readonly FogViewChange[];
  /** What to show and log. It is never folded: `changes` has the result. */
  readonly events: readonly unknown[];
  /** The whole battle, sent when it is over. It replaces the view. */
  readonly record?: readonly unknown[];
}
