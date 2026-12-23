/**
 * IValuedComponent - Economic properties interface
 * Components with economic value SHALL implement IValuedComponent.
 */

/**
 * Interface for components that have economic value.
 * Provides cost in C-Bills and Battle Value for army construction.
 */
export interface IValuedComponent {
  /**
   * Cost of the component in C-Bills.
   * MUST be >= 0.
   */
  readonly cost: number;

  /**
   * Battle Value of the component.
   * Used for balancing in games.
   * MUST be >= 0.
   */
  readonly battleValue: number;
}
