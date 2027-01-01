/**
 * What the players of one side learned after a point the game master wants to
 * go back to. The battle forgets it, they do not. Only the game master gets it.
 */
import type { FogDetail } from './FogView';
import type { GamePhase, GameSide } from './GameSessionCoreTypes';
import type { IHexCoordinate } from './HexGridInterfaces';

/** A unit found, known better, or seen again since the point. */
export interface ILearnedUnit {
  readonly unitId: string;
  /** What the side knew of it at the point; null for a unit it had not found. */
  readonly then: FogDetail | null;
  /** The most it has known of it since. */
  readonly now: FogDetail;
}

/**
 * Something given or laid before the point that the side did not know of then:
 * a sealed order, artillery in the air, work on demolition charges, the hex a
 * unit is to arrive in, from off the map or out of a tunnel, or a hidden
 * minefield.
 */
export interface ILearnedSecret {
  readonly kind: 'order' | 'artillery' | 'charges' | 'arrival' | 'minefield';
  /** Whose order it was; absent for a minefield. */
  readonly unitId?: string;
  /** The hex that was given away; an order may have none. */
  readonly hex?: IHexCoordinate;
  /** Where in the record it was given; absent for what lay there from the start. */
  readonly given?: {
    readonly sequence: number;
    readonly turn: number;
    readonly phase: GamePhase;
  };
}

export interface ISideLearned {
  readonly side: GameSide;
  readonly units: readonly ILearnedUnit[];
  readonly secrets: readonly ILearnedSecret[];
}
