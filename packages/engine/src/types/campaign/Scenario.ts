/**
 * Scenario and Objective entities for campaign missions
 *
 * A Scenario represents a single battle/engagement within a mission.
 * Each scenario has objectives that determine success or failure.
 *
 * Based on MekHQ Scenario.java and ScenarioObjective.java, simplified for MVP.
 *
 * @module campaign/Scenario
 */

import type { IScenarioConditions } from './scenario/scenarioTypes';

import { ScenarioStatus } from './enums/ScenarioStatus';

// =============================================================================
// Objective Type
// =============================================================================

/**
 * Types of scenario objectives.
 *
 * - Destroy: Eliminate specific targets
 * - Capture: Capture a location or unit
 * - Defend: Hold a position for a duration
 * - Escort: Protect a unit/convoy to destination
 * - Recon: Scout an area and report
 * - Withdraw: Safely extract forces
 * - Custom: User-defined objective
 */
export type ObjectiveType =
  | 'Destroy'
  | 'Capture'
  | 'Defend'
  | 'Escort'
  | 'Recon'
  | 'Withdraw'
  | 'Custom';

// =============================================================================
// Objective Interface
// =============================================================================

/**
 * A single objective within a scenario.
 *
 * Objectives define what must be accomplished for a scenario to be
 * considered successful. Required objectives must all be completed
 * for full success; optional objectives provide bonuses.
 *
 * @example
 * const objective: IObjective = {
 *   id: 'obj-001',
 *   description: 'Destroy the enemy command lance',
 *   type: 'Destroy',
 *   completed: false,
 *   required: true,
 * };
 */
export interface IObjective {
  /** Unique identifier */
  readonly id: string;

  /** Human-readable description of the objective */
  readonly description: string;

  /** Type of objective */
  readonly type: ObjectiveType;

  /** Whether this objective has been completed */
  readonly completed: boolean;

  /** Whether this objective is required for mission success */
  readonly required: boolean;
}

// =============================================================================
// Scenario Interface
// =============================================================================

/**
 * A scenario (battle/engagement) within a mission.
 *
 * Scenarios represent individual battles that make up a mission.
 * Each scenario has a set of objectives, deployed forces, and
 * terrain/map configuration.
 *
 * @example
 * const scenario: IScenario = {
 *   id: 'scenario-001',
 *   name: 'Supply Depot Raid',
 *   status: ScenarioStatus.PENDING,
 *   missionId: 'mission-001',
 *   deployedForceIds: ['force-alpha', 'force-bravo'],
 *   objectives: [objective1, objective2],
 *   terrainType: 'Urban',
 *   mapSize: { width: 30, height: 20 },
 *   opponentForceDescription: 'One lance of medium mechs with infantry support',
 *   date: '3025-06-20',
 *   createdAt: '2026-01-26T10:00:00Z',
 *   updatedAt: '2026-01-26T10:00:00Z',
 * };
 */
export interface IScenario {
  /** Unique identifier */
  readonly id: string;

  /** Scenario name */
  readonly name: string;

  /** Current scenario status */
  readonly status: ScenarioStatus;

  /** Parent mission ID */
  readonly missionId: string;

  /** IDs of forces deployed to this scenario */
  readonly deployedForceIds: readonly string[];

  /** Scenario objectives */
  readonly objectives: readonly IObjective[];

  /** Terrain type (e.g., 'Urban', 'Forest', 'Desert', 'Plains') */
  readonly terrainType: string;

  /** Map dimensions */
  readonly mapSize: {
    readonly width: number;
    readonly height: number;
  };

  /** Description of opposing forces */
  readonly opponentForceDescription: string;

  /** Date when scenario occurs (ISO date string, e.g., '3025-06-20') */
  readonly date?: string;

  /** Environmental conditions for this scenario (optional) */
  readonly conditions?: IScenarioConditions;

  /** After-action report (filled after completion) */
  readonly report?: string;

  /** Creation timestamp (ISO 8601) */
  readonly createdAt: string;

  /** Last update timestamp (ISO 8601) */
  readonly updatedAt: string;
}

// =============================================================================
// Factory Functions
// =============================================================================

/**
 * Creates a new scenario with default values.
 *
 * @param params - Scenario parameters
 * @returns A new IScenario instance
 *
 * @example
 * const scenario = createScenario({
 *   id: 'scenario-001',
 *   name: 'Supply Depot Raid',
 *   missionId: 'mission-001',
 * });
 */
export function createScenario(params: {
  id: string;
  name: string;
  missionId: string;
  status?: ScenarioStatus;
  deployedForceIds?: string[];
  objectives?: IObjective[];
  terrainType?: string;
  mapSize?: { width: number; height: number };
  opponentForceDescription?: string;
  date?: string;
  report?: string;
}): IScenario {
  const now = new Date().toISOString();
  return {
    id: params.id,
    name: params.name,
    status: params.status ?? ScenarioStatus.PENDING,
    missionId: params.missionId,
    deployedForceIds: params.deployedForceIds ?? [],
    objectives: params.objectives ?? [],
    terrainType: params.terrainType ?? 'Plains',
    mapSize: params.mapSize ?? { width: 30, height: 20 },
    opponentForceDescription:
      params.opponentForceDescription ?? 'Unknown forces',
    date: params.date,
    report: params.report,
    createdAt: now,
    updatedAt: now,
  };
}
