/**
 * Encounter System Interfaces
 * Type definitions for encounter configuration and game setup.
 */
import type { IBattlefieldOrigin } from '@/types/battlefield/Battlefield';
import type { IMapPlace } from '@/types/battlefield/MapChoice';
import type { IEnvironmentalConditions } from '@/types/gameplay/EnvironmentalConditions';
import type { FogDetail } from '@/types/gameplay/FogView';
import type { IHexTerrain } from '@/types/gameplay/TerrainTypeDefinitions';
import type { EncounterMission } from '@/types/scenario/BattleMission';
import type { IMinefieldSetting } from '@/utils/gameplay/minefields/minefieldSetting';

// Enums

/**
 * Encounter lifecycle status.
 */
export enum EncounterStatus {
  /** Configuration incomplete */
  Draft = 'draft',
  /** All required fields set, ready to launch */
  Ready = 'ready',
  /** Game session created and active */
  Launched = 'launched',
  /** Game finished */
  Completed = 'completed',
}

/**
 * Victory condition types.
 */
export enum VictoryConditionType {
  /** Eliminate all enemy units */
  DestroyAll = 'destroy_all',
  /** Put a share of the enemy units (`threshold` percent) out of the fight */
  Cripple = 'cripple',
  /** Force enemy to flee the map */
  Retreat = 'retreat',
  /** Turn limit reached - compare remaining BV */
  TurnLimit = 'turn_limit',
  /** A base, a breakthrough or control points (`mission`) */
  Mission = 'mission',
  /** Custom objective-based condition */
  Custom = 'custom',
}

/**
 * Pilot skill templates for OpFor generation.
 */
export enum PilotSkillTemplate {
  /** Green pilots: 5/6 */
  Green = 'green',
  /** Regular pilots: 4/5 */
  Regular = 'regular',
  /** Veteran pilots: 3/4 */
  Veteran = 'veteran',
  /** Elite pilots: 2/3 */
  Elite = 'elite',
  /** Mixed skills */
  Mixed = 'mixed',
}

/**
 * Scenario template types.
 */
export enum ScenarioTemplateType {
  /** 1v1 mech duel */
  Duel = 'duel',
  /** Lance vs lance (4v4) */
  Skirmish = 'skirmish',
  /** Company battle (12v12) */
  Battle = 'battle',
  /** Blank configuration */
  Custom = 'custom',
}

/**
 * Terrain preset types.
 */
export enum TerrainPreset {
  /** No terrain features */
  Clear = 'clear',
  /** Light woods scattered */
  LightWoods = 'light_woods',
  /** Heavy forest */
  HeavyWoods = 'heavy_woods',
  /** Urban environment */
  Urban = 'urban',
  /** Rocky/mountainous */
  Rough = 'rough',
}

// Core Interfaces

/**
 * Victory condition definition.
 */
export interface IVictoryCondition {
  /** Condition type */
  readonly type: VictoryConditionType;
  /** For custom conditions: description */
  readonly description?: string;
  /** For turn limit: max turns */
  readonly turnLimit?: number;
  /** For cripple: percentage threshold (default 50) */
  readonly threshold?: number;
  /** For a mission: what it is and who attacks */
  readonly mission?: EncounterMission;
}

/** What decides a battle when nothing else was chosen. */
export const DEFAULT_VICTORY_CONDITIONS: readonly IVictoryCondition[] = [
  { type: VictoryConditionType.DestroyAll },
];

/** Who decides a custom objective; null for a condition the rules judge. */
export function victoryDecidedByNote(
  type: VictoryConditionType,
): string | null {
  return type === VictoryConditionType.Custom
    ? 'People decide when it is met: the game master or both sides in a hosted match, you alone against the computer. The last side standing and a turn limit still end the battle.'
    : null;
}

/** The longest custom objective description the editor takes. */
export const CUSTOM_OBJECTIVE_MAX_LENGTH = 100;

/** The part of a MegaMek board file that an encounter is fought on. */
export interface IImportedBoard {
  /** The file's name without `.board`. */
  readonly name: string;
  /** The map radius cut from the middle of the board. */
  readonly radius: number;
  /** Half the width of a rectangle (`IBoardSize`). Absent: a hexagon. */
  readonly halfWidth?: number;
  /** Size of the board in the file. */
  readonly width: number;
  readonly height: number;
  /** Hexes of the file that lie outside the map. */
  readonly hexesOutside: number;
  /** The map's hexes that are not plain level 0 clear ground. */
  readonly hexes: readonly IHexTerrain[];
  /** MegaMek terrain on the map that was not loaded at all. */
  readonly leftOut: readonly string[];
  /** Terrain loaded as something simpler, one phrase each. */
  readonly simplified: readonly string[];
}

/**
 * Map configuration for an encounter.
 */
export interface IMapConfiguration {
  /** Hex radius from center (e.g., 5 = 11x11 hex grid) */
  readonly radius: number;
  /** Terrain preset */
  readonly terrain: TerrainPreset;
  /** Another map of the same terrain. Absent: the first map of that terrain. */
  readonly mapNumber?: number;
  /** Player deployment zone (edge hexes) */
  readonly playerDeploymentZone: 'north' | 'south' | 'east' | 'west';
  /** Opponent deployment zone (opposite of player) */
  readonly opponentDeploymentZone: 'north' | 'south' | 'east' | 'west';
  /** Light, weather, wind and gravity. Absent: a clear day at 1 G. */
  readonly conditions?: IEnvironmentalConditions;
  /**
   * Hidden minefields laid at the start. Absent: none. `null` only appears in
   * an update, to take a stored setting away.
   */
  readonly minefields?: IMinefieldSetting | null;
  /**
   * The most the player learns about an enemy unit in a battle they fight
   * here. Absent: they see everything. `null` only appears in an update, to
   * take a stored setting away.
   */
  readonly hiddenInformation?: FogDetail | null;
  /**
   * The turn each late unit arrives, by its slot in either force. Absent:
   * everyone starts on the map. An update sends all of them, or `null` for none.
   */
  readonly arrivals?: Readonly<Record<string, number>> | null;
  /**
   * The slots of either force whose aircraft start on the ground. Absent: they
   * all start in the air. An update sends all of them, or `null` for none.
   */
  readonly onGround?: readonly string[] | null;
  /**
   * The vehicle each unit starts in, both by their slot in the same force.
   * Absent: everyone starts on the map. An update sends all of them, or `null`
   * for none.
   */
  readonly aboard?: Readonly<Record<string, string>> | null;
  /**
   * A loaded board file. It replaces the terrain preset and decides the
   * radius. `null` only appears in an update, to take a stored board away.
   */
  readonly board?: IImportedBoard | null;
  /**
   * Where the board's hexes came from. Stored only with a board; `originOf`
   * says whether it still counts. `null` only appears in an update.
   */
  readonly origin?: IBattlefieldOrigin | null;
  /**
   * The planet a generated map was chosen on, for the map picker. Counts only
   * beside a board with its origin. `null` only appears in an update.
   */
  readonly place?: IMapPlace | null;
  /**
   * Why the stored board cannot be used. Set when an encounter is read, never
   * stored; no battle is launched while it is set.
   */
  readonly boardError?: string;
}

/**
 * Opposing force generation configuration.
 */
export interface IOpForConfig {
  /** Target Battle Value (absolute) */
  readonly targetBV?: number;
  /** Target BV as percentage of player force (e.g., 100 = equal) */
  readonly targetBVPercent?: number;
  /** Era filter (optional) */
  readonly era?: string;
  /** Faction filter (optional) */
  readonly faction?: string;
  /** Unit type filter (optional) */
  readonly unitTypes?: readonly string[];
  /** Pilot skill template */
  readonly pilotSkillTemplate: PilotSkillTemplate;
}

/**
 * Campaign linkage stamped on an encounter that was generated from a
 * campaign scenario.
 *
 * The scenario-event → encounter bridge writes this so every downstream
 * step (session launch, post-battle attribution) can thread linkage back
 * to the originating contract and scenario. Standalone (non-campaign)
 * encounters leave `campaignMeta` undefined.
 */
export interface IEncounterCampaignMeta {
  /** Campaign that owns the originating scenario. */
  readonly campaignId: string;
  /** Contract the scenario was generated for. */
  readonly contractId: string;
  /** Deterministic scenario id that produced this encounter. */
  readonly scenarioId: string;
}

/**
 * Reference to a force.
 */
export interface IForceReference {
  /** Force ID */
  readonly forceId: string;
  /** Force name (for display) */
  readonly forceName: string;
  /** Total BV of force */
  readonly totalBV: number;
  /** Unit count */
  readonly unitCount: number;
}

/**
 * Encounter entity.
 */
export interface IEncounter {
  /** Unique identifier */
  readonly id: string;
  /** Encounter name */
  readonly name: string;
  /** Optional description */
  readonly description?: string;
  /** Current status */
  readonly status: EncounterStatus;
  /** Scenario template used (if any) */
  readonly template?: ScenarioTemplateType;
  /**
   * Player force reference.
   *
   * `undefined` — no force was ever stored for this encounter.
   * `null`      — a force was stored but the referenced row is gone.
   *               The hydration boundary (`EncounterService.hydrateEncounter`)
   *               sets this slot to `null` when the resolver returns null,
   *               so downstream UI / helpers can distinguish "never set" from
   *               "set but broken". See repair-broken-encounter-drafts.
   */
  readonly playerForce?: IForceReference | null;
  /**
   * Opponent force reference (explicit).
   *
   * Same null-vs-undefined distinction as `playerForce` — null means a stored
   * ref no longer resolves, undefined means none was ever stored.
   */
  readonly opponentForce?: IForceReference | null;
  /** Opponent force config (for generation) */
  readonly opForConfig?: IOpForConfig;
  /** Map configuration */
  readonly mapConfig: IMapConfiguration;
  /** Victory conditions */
  readonly victoryConditions: readonly IVictoryCondition[];
  /** Optional rules enabled */
  readonly optionalRules: readonly string[];
  /** Created timestamp */
  readonly createdAt: string;
  /** Updated timestamp */
  readonly updatedAt: string;
  /** Launched game session ID (if launched) */
  readonly gameSessionId?: string;
  /**
   * Campaign linkage — present only when the encounter was generated
   * from a campaign scenario by the
   * scenario-event → encounter bridge. Undefined for standalone
   * encounters authored outside a campaign.
   */
  readonly campaignMeta?: IEncounterCampaignMeta;
  /**
   * Set when Solo operations fight this battle. Only the encounter list tells
   * it; it is not stored with the encounter.
   */
  readonly soloOperation?: boolean;
}

/**
 * Encounter creation input.
 */
export interface ICreateEncounterInput {
  /** Encounter name */
  readonly name: string;
  /** Optional description */
  readonly description?: string;
  /** Scenario template to apply */
  readonly template?: ScenarioTemplateType;
  /**
   * The hosted co-op mission match the encounter is for. A match has one
   * encounter: a second create returns it.
   */
  readonly hostedMatchId?: string;
  /** The new encounter's id, so the page can ask for it if the answer is lost. */
  readonly id?: string;
}

/**
 * Encounter update input.
 */
export interface IUpdateEncounterInput {
  /** Updated name */
  readonly name?: string;
  /** Updated description; null clears it */
  readonly description?: string | null;
  /** Updated player force; null clears it, as for the opponent below */
  readonly playerForceId?: string | null;
  /** Updated opponent force (explicit) */
  readonly opponentForceId?: string | null;
  /** Updated OpFor config */
  readonly opForConfig?: IOpForConfig | null;
  /** Updated map config */
  readonly mapConfig?: Partial<IMapConfiguration>;
  /** Updated victory conditions */
  readonly victoryConditions?: readonly IVictoryCondition[];
  /** Updated optional rules */
  readonly optionalRules?: readonly string[];
}

// Scenario Templates

/**
 * Scenario template definition.
 */
export interface IScenarioTemplate {
  /** Template type */
  readonly type: ScenarioTemplateType;
  /** Display name */
  readonly name: string;
  /** Description */
  readonly description: string;
  /** Default map configuration */
  readonly defaultMapConfig: IMapConfiguration;
  /** Default victory conditions */
  readonly defaultVictoryConditions: readonly IVictoryCondition[];
  /** Suggested unit count per side */
  readonly suggestedUnitCount: number;
  /** Suggested BV range */
  readonly suggestedBVRange: { min: number; max: number };
}

/**
 * Built-in scenario templates.
 */
export const SCENARIO_TEMPLATES: readonly IScenarioTemplate[] = [
  {
    type: ScenarioTemplateType.Duel,
    name: 'Duel',
    description: 'One-on-one mech combat',
    defaultMapConfig: {
      radius: 5,
      terrain: TerrainPreset.Clear,
      playerDeploymentZone: 'south',
      opponentDeploymentZone: 'north',
    },
    defaultVictoryConditions: [{ type: VictoryConditionType.DestroyAll }],
    suggestedUnitCount: 1,
    suggestedBVRange: { min: 500, max: 3000 },
  },
  {
    type: ScenarioTemplateType.Skirmish,
    name: 'Skirmish',
    description: 'Lance vs Lance engagement',
    defaultMapConfig: {
      radius: 8,
      terrain: TerrainPreset.Clear,
      playerDeploymentZone: 'south',
      opponentDeploymentZone: 'north',
    },
    defaultVictoryConditions: [
      { type: VictoryConditionType.Cripple, threshold: 50 },
      { type: VictoryConditionType.TurnLimit, turnLimit: 15 },
    ],
    suggestedUnitCount: 4,
    suggestedBVRange: { min: 4000, max: 8000 },
  },
  {
    type: ScenarioTemplateType.Battle,
    name: 'Battle',
    description: 'Company-scale engagement',
    defaultMapConfig: {
      radius: 12,
      terrain: TerrainPreset.Clear,
      playerDeploymentZone: 'south',
      opponentDeploymentZone: 'north',
    },
    defaultVictoryConditions: [
      { type: VictoryConditionType.Cripple, threshold: 60 },
      { type: VictoryConditionType.TurnLimit, turnLimit: 20 },
    ],
    suggestedUnitCount: 12,
    suggestedBVRange: { min: 12000, max: 24000 },
  },
  {
    type: ScenarioTemplateType.Custom,
    name: 'Custom',
    description: 'Build your own scenario',
    defaultMapConfig: {
      radius: 6,
      terrain: TerrainPreset.Clear,
      playerDeploymentZone: 'south',
      opponentDeploymentZone: 'north',
    },
    defaultVictoryConditions: [{ type: VictoryConditionType.DestroyAll }],
    suggestedUnitCount: 1,
    suggestedBVRange: { min: 0, max: 100000 },
  },
];

// Validation

/**
 * Encounter validation result.
 */
export interface IEncounterValidationResult {
  /** Is encounter valid? */
  readonly valid: boolean;
  /** Validation errors */
  readonly errors: readonly string[];
  /** Validation warnings */
  readonly warnings: readonly string[];
}

/**
 * Validate an encounter is ready to launch.
 */
export function validateEncounter(
  encounter: IEncounter,
): IEncounterValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  // Required: name
  if (!encounter.name || encounter.name.trim().length === 0) {
    errors.push('Encounter name is required');
  }

  // Required: player force
  if (!encounter.playerForce) {
    errors.push('Player force must be selected');
  }

  // Required: opponent force OR opFor config
  if (!encounter.opponentForce && !encounter.opForConfig) {
    errors.push('Opponent force or OpFor configuration is required');
  }

  // Required: at least one victory condition
  if (encounter.victoryConditions.length === 0) {
    errors.push('At least one victory condition is required');
  }

  // Validate victory conditions
  for (const vc of encounter.victoryConditions) {
    if (vc.type === VictoryConditionType.Custom && !vc.description?.trim()) {
      errors.push('Describe the custom objective');
    }
    // A convoy gets away or it does not (`battleSetup` gives it no limit).
    if (
      vc.type === VictoryConditionType.Mission &&
      vc.mission?.kind !== 'convoy' &&
      !encounter.victoryConditions.some(
        ({ type }) => type === VictoryConditionType.TurnLimit,
      )
    ) {
      errors.push('A mission needs a turn limit');
    }
    if (
      vc.type === VictoryConditionType.TurnLimit &&
      (!vc.turnLimit || vc.turnLimit <= 0)
    ) {
      errors.push(
        'Turn limit victory condition requires a positive turn limit',
      );
    }
  }

  // Warnings
  if (encounter.playerForce && encounter.opponentForce) {
    const bvDiff = Math.abs(
      encounter.playerForce.totalBV - encounter.opponentForce.totalBV,
    );
    const avgBV =
      (encounter.playerForce.totalBV + encounter.opponentForce.totalBV) / 2;
    if (bvDiff / avgBV > 0.3) {
      warnings.push(
        'Force BV difference is greater than 30% - battle may be unbalanced',
      );
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

/**
 * Type guard for IEncounter.
 */
export function isEncounter(obj: unknown): obj is IEncounter {
  if (typeof obj !== 'object' || obj === null) return false;
  const enc = obj as IEncounter;
  return (
    typeof enc.id === 'string' &&
    typeof enc.name === 'string' &&
    typeof enc.status === 'string' &&
    typeof enc.mapConfig === 'object' &&
    Array.isArray(enc.victoryConditions)
  );
}
