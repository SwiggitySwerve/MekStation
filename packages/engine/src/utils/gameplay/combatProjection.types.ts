import type {
  IEnvironmentalConditions,
  IGameState,
  IHexCoordinate,
  IHexGrid,
  IUnitToken,
  IWeaponStatus,
} from '@/types/gameplay';

import type { RecordedFiringFacts } from './recordedFiringFacts';

export interface ICombatProjectionInput {
  readonly firingFactsByUnit?: RecordedFiringFacts;
  readonly attacker: IUnitToken | null;
  readonly targetUnitId?: string | null;
  /** First declaration for this attacker this turn, if any. */
  readonly firedTargetIds?: readonly string[];
  /** What the attacker declares this turn, in order (`proneFire`). */
  readonly declaredWeaponIds?: readonly string[];
  /** Offensive declarations for spotter penalties, excluding reactive defenses. */
  readonly attackingUnitIds?: ReadonlySet<string>;
  readonly hexes: readonly IHexCoordinate[];
  readonly grid: IHexGrid;
  readonly tokens: readonly IUnitToken[];
  readonly weapons: readonly IWeaponStatus[];
  readonly combatState?: IGameState | null;
  readonly optionalRules?: readonly string[];
  readonly environmentalConditions?: IEnvironmentalConditions;
}
