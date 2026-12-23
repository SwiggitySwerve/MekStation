/** The movement choice and MP totals that the board's movement key shows. */
export type MapMovementKind = 'walk' | 'run' | 'jump';

export interface MapMovementPointLegendState {
  readonly active: MapMovementKind;
  readonly jumpAvailable: boolean;
  readonly movementMode?: string;
  readonly walkMP?: number;
  readonly runMP?: number;
  readonly jumpMP?: number;
  /**
   * Render a compact, passive colour key with no current, pressed or
   * selectable state (another control owns the movement choice).
   */
  readonly keyOnly?: boolean;
}
