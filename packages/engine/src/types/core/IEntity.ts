/**
 * IEntity - Base entity interface
 * All entities in the system SHALL extend from IEntity, providing universal identification.
 */

import type { IIdentifiable } from './IIdentifiable';

/**
 * Base interface for all entities in the MekStation system.
 * Provides universal identification properties that all entities must have.
 */
export interface IEntity extends IIdentifiable {
  /**
   * Display name for this entity.
   * Should be human-readable and suitable for UI display.
   */
  readonly name: string;
}
