import type {
  IAttackDeclaredPayload,
  IAttackResolvedPayload,
  ICombatRangeHex,
  IGameEvent,
  IToHitCalculation,
  IToHitModifier,
} from '@/types/gameplay';
import type {
  ICalculationStage,
  ICalculationSummary,
} from '@/utils/validation/calculationAudit';

/**
 * Modifier observation accepted by the read-only ranged attack calculation
 * audit. Works with both `IToHitModifier` (events/projections) and
 * `IToHitModifierDetail` (`calculateToHit`).
 */
export type RangedAttackModifierObservation = Pick<
  IToHitModifier,
  'name' | 'value' | 'source' | 'description'
>;

export type RangedAttackEnrichmentMode =
  | 'full'
  | 'compact'
  | 'partial'
  | 'none';

export type WeaponDeclarationEnrichmentMode =
  | 'explicit'
  | 'compact-inherited'
  | 'partial-missing-modifiers'
  | 'partial-missing-to-hit'
  | 'missing-weapon-entry';

export interface IRangedAttackEnrichmentInfo {
  readonly mode: RangedAttackEnrichmentMode;
  readonly absentOptionalFields: readonly string[];
  readonly perWeapon: Readonly<Record<string, WeaponDeclarationEnrichmentMode>>;
}

export interface IRangedAttackWeaponAudit {
  readonly weaponId: string;
  readonly stagePrefix: string;
  readonly declarationEnrichment?: WeaponDeclarationEnrichmentMode;
  readonly absentOptionalFields: readonly string[];
  readonly stages: readonly ICalculationStage[];
  readonly summary: ICalculationSummary;
}

export interface IRangedAttackCalculationAuditInput {
  /** Optional volley-level output from `calculateToHit` / `calculateToHitWithC3`. */
  readonly calculation?: IToHitCalculation;
  /** Optional per-weapon outputs from `calculateToHit` / `calculateToHitWithC3`. */
  readonly weaponCalculations?: Readonly<Record<string, IToHitCalculation>>;
  /** Optional committed or tactical-map ranged attack projection (`ICombatRangeHex`). */
  readonly projection?: ICombatRangeHex;
  /** Optional authoritative `AttackDeclared` event or payload (full or raw compact). */
  readonly declared?: IAttackDeclaredPayload | IGameEvent;
  /** Optional authoritative `AttackResolved` events or payloads. */
  readonly resolved?: readonly (IAttackResolvedPayload | IGameEvent)[];
}

export interface IRangedAttackEventsExtractInput {
  readonly events: readonly IGameEvent[];
  readonly fromIndex?: number;
  readonly attackerId?: string;
  readonly targetId?: string;
  readonly turn?: number;
}

export interface IExtractedRangedAttackEvents {
  readonly declaredEvent?: IGameEvent;
  readonly declared?: IAttackDeclaredPayload;
  readonly resolvedEvents: readonly IGameEvent[];
  readonly resolved: readonly IAttackResolvedPayload[];
}

export interface IRangedAttackEventsAuditInput extends IRangedAttackEventsExtractInput {
  readonly calculation?: IToHitCalculation;
  readonly weaponCalculations?: Readonly<Record<string, IToHitCalculation>>;
  readonly projection?: ICombatRangeHex;
  /**
   * When true, missing `AttackResolved` events for declared weapons are audited
   * as `'missing'` findings even if zero resolution events appear in `events`.
   */
  readonly requireResolution?: boolean;
}

export interface IRangedAttackCalculationAudit {
  readonly stages: readonly ICalculationStage[];
  readonly volleyStages: readonly ICalculationStage[];
  readonly weapons: readonly IRangedAttackWeaponAudit[];
  readonly summary: ICalculationSummary;
  readonly enrichment?: IRangedAttackEnrichmentInfo;
}
