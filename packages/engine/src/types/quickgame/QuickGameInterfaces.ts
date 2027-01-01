/**
 * Quick Game Interfaces
 * Type definitions for quick session mode - standalone games without campaign persistence.
 */

import type { Landform } from '../battlefield/SiteProfile';
import type { IEnvironmentalConditions } from '../gameplay/EnvironmentalConditions';
import type { FogDetail } from '../gameplay/FogView';
import type { IGeneratedScenario } from '../scenario';
import type { IScenarioBattlefield } from '../scenario/ScenarioGeneration';

import {
  GameStatus,
  GamePhase,
  type IGameEvent,
  type IGameSession,
} from '../gameplay';
import { Era } from '../temporal/Era';

// Enums

/**
 * Quick game setup wizard steps.
 */
export enum QuickGameStep {
  /** Select units for player force */
  SelectUnits = 'select_units',
  /** Configure scenario (difficulty, modifiers, etc.) */
  ConfigureScenario = 'configure_scenario',
  /** Review and confirm setup */
  Review = 'review',
  /** Game in progress */
  Playing = 'playing',
  /** Game completed, showing results */
  Results = 'results',
}

export type QuickGameTacticalMode = 'interactive' | 'spectator';

export interface IQuickGameTacticalSession {
  readonly id: string;
  readonly mode: QuickGameTacticalMode;
}

// Unit Instance Interfaces

/**
 * Temporary unit instance for quick games.
 * Not persisted to database - exists only for the session.
 */
export interface IQuickGameUnit {
  /** Unique instance ID (generated per session) */
  readonly instanceId: string;
  /** Reference to the source unit definition */
  readonly sourceUnitId: string;
  /** Unit name (may be customized) */
  readonly name: string;
  /** Unit chassis/variant */
  readonly chassis: string;
  /** Unit variant name */
  readonly variant: string;
  /** Battle Value */
  readonly bv: number;
  /** Tonnage */
  readonly tonnage: number;
  /** Pilot gunnery skill */
  readonly gunnery: number;
  /** Pilot piloting skill */
  readonly piloting: number;
  /** Pilot name (optional) */
  readonly pilotName?: string;
  /** Maximum armor by location (for reset) */
  readonly maxArmor: Record<string, number>;
  /** Maximum internal structure by location (for reset) */
  readonly maxStructure: Record<string, number>;
  /** Current armor by location */
  armor: Record<string, number>;
  /** Current internal structure by location */
  structure: Record<string, number>;
  /** Current heat level */
  heat: number;
  /** Is unit destroyed */
  isDestroyed: boolean;
  /** Is unit withdrawn */
  isWithdrawn: boolean;
  /** A convoy truck the launch added; it is no part of the chosen force. */
  readonly isConvoy?: boolean;
  /** A reinforcement the launch added, and the turn it arrives. */
  readonly arrivesOnTurn?: number;
}

/**
 * Request to add a unit to quick game.
 */
export interface IQuickGameUnitRequest {
  /** Source unit ID from compendium/vault */
  readonly sourceUnitId: string;
  /** Unit name */
  readonly name: string;
  /** Chassis name */
  readonly chassis: string;
  /** Variant name */
  readonly variant: string;
  /** Battle Value */
  readonly bv: number;
  /** Tonnage */
  readonly tonnage: number;
  /** Pilot gunnery skill (default 4) */
  readonly gunnery?: number;
  /** Pilot piloting skill (default 5) */
  readonly piloting?: number;
  /** Pilot name */
  readonly pilotName?: string;
  /** Initial armor values by location */
  readonly maxArmor: Record<string, number>;
  /** Initial structure values by location */
  readonly maxStructure: Record<string, number>;
}

// Quick Game State Interfaces

/**
 * Player force configuration for quick game.
 */
export interface IQuickGameForce {
  /** Force display name */
  readonly name: string;
  /** Units in the force */
  readonly units: readonly IQuickGameUnit[];
  /** Total BV of the force */
  readonly totalBV: number;
  /** Total tonnage */
  readonly totalTonnage: number;
}

/**
 * Quick game scenario configuration.
 */
export interface IQuickGameScenarioConfig {
  /** Difficulty multiplier (0.5 - 2.0) */
  readonly difficulty: number;
  /** Number of modifiers to apply */
  readonly modifierCount: number;
  /** Allow negative modifiers */
  readonly allowNegativeModifiers: boolean;
  /**
   * Specific scenario type; `quick-game/quickGameScenarios.ts` says what each
   * means. Default: `Annihilation`.
   */
  readonly scenarioType?:
    | 'Annihilation'
    | 'CTF'
    | 'Defend'
    | 'Breakthrough'
    | 'ControlPoints'
    | 'ConvoyEscort'
    | 'ConvoyRaid';
  /**
   * AI difficulty tier, the same four the campaign system
   * uses for opfor generation. Default: `Regular`.
   */
  readonly aiTier?: 'Green' | 'Regular' | 'Veteran' | 'Elite';
  /** Enemy faction */
  readonly enemyFaction?: string;
  /**
   * Era of the enemy force: it picks the unit list and bars machines introduced
   * after it. A game saved without one draws its faction's whole list.
   */
  readonly era?: Era;
  /**
   * The light, weather, wind and gravity the player chose. What is absent is
   * left to the scenario's battle modifiers.
   */
  readonly conditions?: Partial<IEnvironmentalConditions>;
  /** Ids of the `BATTLE_SETUP_RULES` switched on. */
  readonly optionalRules?: readonly string[];
  /**
   * The most the player learns of an enemy unit they find. Absent, everything
   * is open. Only a battle the player fights hides anything.
   */
  readonly hiddenInformation?: FogDetail;
  /** Biome preference */
  readonly biome?: string;
  /**
   * Set when the battle is fought on a generated map, with its landform; none
   * is any. The biome is then not chosen.
   */
  readonly battlefield?: { readonly landform?: Landform };
  /** Campaign year for unit filtering (optional). When set, units are filtered by introduction/extinction dates. Defaults to 3025 (Late Succession Wars). See isAvailableInYear() in types/core/ITemporalEntity for filtering logic. */
  readonly year?: number;
}

/**
 * Complete quick game instance.
 * Stored in session storage, not persisted to database.
 */
export interface IQuickGameInstance {
  /** Unique game ID (generated per session) */
  readonly id: string;
  /** Game status */
  status: GameStatus;
  /** Current setup step */
  step: QuickGameStep;
  /** Player force */
  playerForce: IQuickGameForce;
  /** Generated opponent force */
  opponentForce: IQuickGameForce | null;
  /** Scenario configuration */
  scenarioConfig: IQuickGameScenarioConfig;
  /** Generated scenario (after configuration) */
  scenario: IGeneratedScenario | null;
  /** Current game phase */
  phase: GamePhase;
  /** Current turn number */
  turn: number;
  /** Game events (for replay) */
  events: IGameEvent[];
  /** Winner (if game completed) */
  winner: 'player' | 'opponent' | 'draw' | null;
  /** Victory reason */
  victoryReason: string | null;
  /** Session start time */
  readonly startedAt: string;
  /** Session end time */
  endedAt: string | null;
  /** Recoverable tactical launch linked to this quick game, when applicable. */
  activeTacticalSession?: IQuickGameTacticalSession | null;
}

/**
 * Quick game store state.
 */
export interface IQuickGameState {
  /** Current game instance */
  game: IQuickGameInstance | null;
  /** Is loading */
  isLoading: boolean;
  /** A battle to play or watch is being stored: its setup is settled */
  isStoringBattle: boolean;
  /** Error message */
  error: string | null;
  /**
   * Debug `?seed=N` override parsed from the quick-game page's query string
   * (mirrors `multiplayerHttpServer.js`'s MP seed parse). Consumed by
   * `startBattle` / `startSpectatorMode` / `startInteractiveSkirmish` via
   * `createEngineForQuickGame`; `null` (absent/invalid) falls back to
   * `Date.now()`. Not persisted across sessions (excluded from the store's
   * `partialize`) - it is re-derived from the URL on every page load.
   */
  seedOverride: number | null;
}

// Action Interfaces

/**
 * Quick game store actions.
 */
export interface IQuickGameActions {
  /** Start a new quick game */
  startNewGame: () => void;
  /** Add unit to player force */
  addUnit: (unit: IQuickGameUnitRequest) => void;
  /** Remove unit from player force */
  removeUnit: (instanceId: string) => void;
  /** Update unit skills */
  updateUnitSkills: (
    instanceId: string,
    gunnery: number,
    piloting: number,
  ) => void;
  /** Set scenario configuration */
  setScenarioConfig: (config: Partial<IQuickGameScenarioConfig>) => void;
  /** Generate scenario and opponent force */
  generateScenario: () => void;
  /** Store the generated map of scenario `scenarioId`, or take it off */
  setBattlefield: (
    scenarioId: string,
    battlefield: IScenarioBattlefield | undefined,
  ) => void;
  /** Draw a new enemy force; keep the player's force, map and scenario */
  drawAnotherOpponent: () => void;
  /** Give up the opponent being drawn; a late answer changes nothing */
  stopDrawing: () => void;
  /** Advance to next setup step */
  nextStep: () => void;
  /** Go back to previous step */
  previousStep: () => void;
  /** Start the game (move to playing), returning whether validation passed */
  startGame: () => boolean;
  /**
   * Set (or clear, via `null`) the debug `?seed=N` override read from the
   * quick-game page's query string. Consumed internally by the
   * three start actions below via `createEngineForQuickGame`.
   */
  setSeedOverride: (seed: number | null) => void;
  /** Play the whole battle without the player and record its result */
  startBattle: () => Promise<void>;
  /**
   * Give up the battle being started; nothing is recorded. One already being
   * stored stays with its game, but is not opened.
   */
  stopBattle: () => void;
  /** Launch spectator mode (AI vs AI) via InteractiveSession */
  startSpectatorMode: () => Promise<void>;
  /** Launch a human-controlled skirmish via InteractiveSession */
  startInteractiveSkirmish: () => Promise<void>;
  /** Adopt a recorded terminal result only for the same linked quick game. */
  reconcileTacticalCompletion: (
    expectedGameId: string,
    session: IGameSession,
  ) => void;
  /** Reset for a new game with same units */
  playAgain: (resetUnits: boolean) => void;
  /** Clear the current game */
  clearGame: () => void;
  /** Clear error */
  clearError: () => void;
}

/**
 * Create a new quick game instance.
 */
export function createQuickGameInstance(): IQuickGameInstance {
  return {
    id: `quick-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
    status: GameStatus.Setup,
    step: QuickGameStep.SelectUnits,
    playerForce: {
      name: 'Player Force',
      units: [],
      totalBV: 0,
      totalTonnage: 0,
    },
    opponentForce: null,
    scenarioConfig: {
      difficulty: 1.0,
      modifierCount: 2,
      allowNegativeModifiers: true,
      year: 3025,
      era: Era.LATE_SUCCESSION_WARS,
    },
    scenario: null,
    phase: GamePhase.Initiative,
    turn: 0,
    events: [],
    winner: null,
    victoryReason: null,
    startedAt: new Date().toISOString(),
    endedAt: null,
    activeTacticalSession: null,
  };
}

/**
 * Create a quick game unit from a unit request.
 */
export function createQuickGameUnit(
  request: IQuickGameUnitRequest,
): IQuickGameUnit {
  return {
    instanceId: `unit-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
    sourceUnitId: request.sourceUnitId,
    name: request.name,
    chassis: request.chassis,
    variant: request.variant,
    bv: request.bv,
    tonnage: request.tonnage,
    gunnery: request.gunnery ?? 4,
    piloting: request.piloting ?? 5,
    pilotName: request.pilotName,
    maxArmor: { ...request.maxArmor },
    maxStructure: { ...request.maxStructure },
    armor: { ...request.maxArmor },
    structure: { ...request.maxStructure },
    heat: 0,
    isDestroyed: false,
    isWithdrawn: false,
  };
}

/**
 * Calculate force totals.
 */
export function calculateForceTotals(
  units: readonly Pick<IQuickGameUnit, 'bv' | 'tonnage'>[],
): {
  totalBV: number;
  totalTonnage: number;
} {
  return units.reduce(
    (acc, unit) => ({
      totalBV: acc.totalBV + unit.bv,
      totalTonnage: acc.totalTonnage + unit.tonnage,
    }),
    { totalBV: 0, totalTonnage: 0 },
  );
}

export const QUICK_GAME_FORCE_READINESS_ERROR =
  'Both forces need at least one unit. Add more BV, increase difficulty, or choose a different AI tier, then generate again.';

export function hasReadyQuickGameForces(
  game: IQuickGameInstance | null,
): game is IQuickGameInstance & { readonly opponentForce: IQuickGameForce } {
  return (
    game !== null &&
    game.playerForce.units.length > 0 &&
    game.opponentForce !== null &&
    game.opponentForce.units.length > 0
  );
}

/** False while a chosen generated map is not on the scenario. */
export function isQuickGameMapMade({
  scenario,
  scenarioConfig,
}: Pick<IQuickGameInstance, 'scenario' | 'scenarioConfig'>): boolean {
  return !scenarioConfig.battlefield || !!scenario?.battlefield;
}

/**
 * Check if a quick game can advance to playing.
 */
export function canStartGame(game: IQuickGameInstance): boolean {
  return (
    hasReadyQuickGameForces(game) &&
    game.scenario !== null &&
    isQuickGameMapMade(game) &&
    game.step === QuickGameStep.Review
  );
}

/**
 * Session storage key for quick game.
 */
export const QUICK_GAME_STORAGE_KEY = 'mekstation-quick-game';
