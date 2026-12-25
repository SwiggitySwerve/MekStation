/** Units that get on or off a carrier at the end of its move, in order. */
export interface ICargoOrder {
  readonly kind: 'load' | 'unload';
  readonly unitIds: readonly string[];
}
