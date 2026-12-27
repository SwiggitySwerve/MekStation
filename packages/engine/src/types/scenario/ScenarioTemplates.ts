import type { ScenarioObjectiveType, BiomeType } from './ScenarioEnums';

// Victory Condition Interfaces

/**
 * Base victory condition definition.
 */
export interface IVictoryConditionDef {
  /** Unique identifier for this condition type */
  readonly id: string;
  /** Display name */
  readonly name: string;
  /** Description of how to achieve victory */
  readonly description: string;
  /** Is this the primary objective? */
  readonly primary: boolean;
  /** Victory points awarded for completion */
  readonly victoryPoints?: number;
}

/**
 * Destroy-based victory condition.
 */
export interface IDestroyVictoryCondition extends IVictoryConditionDef {
  readonly id: 'destroy_all' | 'destroy_percent' | 'destroy_target';
  /** Percentage of enemy BV to destroy (for destroy_percent) */
  readonly percentage?: number;
}

/**
 * Capture-based victory condition.
 */
export interface ICaptureVictoryCondition extends IVictoryConditionDef {
  readonly id: 'capture_objective' | 'capture_and_hold';
  /** Number of objectives to capture */
  readonly objectiveCount: number;
  /** Turns to hold objective (for capture_and_hold) */
  readonly holdTurns?: number;
}

/**
 * Defend-based victory condition.
 */
export interface IDefendVictoryCondition extends IVictoryConditionDef {
  readonly id: 'defend_objective' | 'survive_turns';
  /** Number of turns to defend */
  readonly turnCount: number;
}

/**
 * Movement-based victory condition.
 */
export interface IMovementVictoryCondition extends IVictoryConditionDef {
  readonly id: 'escort_units' | 'breakthrough' | 'recon';
  /** Number of units that must exit/complete */
  readonly requiredUnits: number;
}

/**
 * Union type for all victory conditions.
 */
export type VictoryCondition =
  | IDestroyVictoryCondition
  | ICaptureVictoryCondition
  | IDefendVictoryCondition
  | IMovementVictoryCondition;

// Scenario Template Interface

/**
 * Scenario template definition.
 * Templates provide pre-configured battle setups.
 */
export interface IScenarioTemplate {
  /** Unique identifier */
  readonly id: string;
  /** Display name */
  readonly name: string;
  /** Description of the scenario */
  readonly description: string;
  /** Objective type */
  readonly objectiveType: ScenarioObjectiveType;
  /** Victory conditions for the player */
  readonly victoryConditions: readonly VictoryCondition[];
  /** Optional turn limit (0 = unlimited) */
  readonly turnLimit: number;
  /** Suggested biomes for this scenario type */
  readonly suggestedBiomes: readonly BiomeType[];
  /** Default BV multiplier for OpFor (1.0 = equal) */
  readonly defaultOpForMultiplier: number;
  /** Minimum player units recommended */
  readonly minPlayerUnits: number;
  /** Maximum player units recommended (0 = no limit) */
  readonly maxPlayerUnits: number;
  /** Tags for categorization */
  readonly tags: readonly string[];
}
