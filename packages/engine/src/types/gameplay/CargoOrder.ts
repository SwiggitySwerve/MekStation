/** Units that get on or off a carrier at the end of its move, in order. */
export interface ICargoOrder {
  readonly kind: 'load' | 'unload';
  readonly unitIds: readonly string[];
}

/** What a vehicle does with its move beside the drive. */
export type ExtraMoveOrder =
  | { readonly shakeOffSwarm: true }
  | { readonly cargo: ICargoOrder };
