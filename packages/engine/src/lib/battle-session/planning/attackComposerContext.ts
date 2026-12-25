import type {
  IGameSession,
  IHexGrid,
  IUnitGameState,
  IUnitToken,
  IWeaponStatus,
} from '@/types/gameplay';
import type { IPhysicalAttackOption } from '@/utils/gameplay/physicalAttacks/types';

/**
 * The context the composer needs to derive legality, forecasts, and ledger
 * totals. Built at the layout from the same session/unit projections the
 * dock already computes (mirrors `IMovementComposerContext`). Inert
 * (`active: false`) outside the weapon-attack phase; the container renders
 * nothing in that case.
 */
export interface IAttackComposerContext {
  /** `true` when the composer owns weapon-attack composition. */
  readonly active: boolean;
  /** The composing unit's id (`null` when nothing is selected). */
  readonly attackerId: string | null;
  /** The composing unit's runtime state (position, facing, heat). */
  readonly unit: IUnitGameState | null;
  /** The composing unit's weapon statuses (readiness, ammo, ranges, heat). */
  readonly weapons: readonly IWeaponStatus[];
  /** Live session — target states, unit names, sides. */
  readonly session: IGameSession | null;
  /** Hex grid for environment legality + cover derivation. */
  readonly grid: IHexGrid | null;
  /** Attacker gunnery, used when the unit state records none. */
  readonly gunnery: number;
  /** Heat dissipation capacity (heat sinks) for the ledger's net heat. */
  readonly heatDissipation: number;
  /** Heat the unit has made this turn by moving, getting up and declared shots. */
  readonly movementHeat: number;
  /**
   * The viewer's map tokens. When given, forecasts read only the units the
   * viewer can see (`viewerKnownCombatState`), the same units as the map's
   * projection frame. Omitted means a full-information view.
   */
  readonly viewerTokens?: readonly IUnitToken[];
  /** Infantry's leg and swarm orders against each target in its hex. */
  readonly antiMekOptionsByTargetId?: Readonly<
    Record<string, readonly IPhysicalAttackOption[]>
  >;
}
