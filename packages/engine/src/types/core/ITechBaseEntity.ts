/**
 * ITechBaseEntity - Tech base classification interface
 * All components and equipment SHALL implement ITechBaseEntity to declare their tech base.
 */

import type { RulesLevel } from '../enums/RulesLevel';
import type { TechBase } from '../enums/TechBase';

/**
 * Interface for entities that have a technology base classification.
 * Required for all equipment and components to determine compatibility.
 */
export interface ITechBaseEntity {
  /**
   * The technology base of this entity.
   * MUST be TechBase.INNER_SPHERE or TechBase.CLAN
   */
  readonly techBase: TechBase;

  /**
   * The rules level/complexity of this entity.
   * Determines which game modes this entity is available in.
   */
  readonly rulesLevel: RulesLevel;
}
