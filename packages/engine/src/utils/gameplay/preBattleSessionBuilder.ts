/**
 * Pre-Battle Skirmish Session Builder
 *
 * Pure helper that converts an `ISkirmishLaunchConfig` produced by the
 * skirmish setup UI (UnitPicker + PilotPicker + MapConfigEditor +
 * DeploymentZonePreview) into a fully-formed `IGameSession`. The helper
 * validates the config first and throws a precise error string when a
 * required piece is missing, so the UI can display the message verbatim.
 */

import type { SPAUnitType } from '@/types/pilot/SPADesignation';

import {
  GameSide,
  type IGameConfig,
  type IGameSession,
  type IGameUnit,
  type IHexGrid,
  type IRepresentedMinefieldState,
  type RangeBracket,
} from '@/types/gameplay';
import { assertSkirmishUnitReference } from '@/types/unit/CombatUnitFamily';
import { createGameSession } from '@/utils/gameplay/gameSession';
import { projectSkirmishPilotAbilities } from '@/utils/gameplay/pilotAbilityProjection';
import { seedHexTerrainFromGrid } from '@/utils/gameplay/sessionTerrain';

export {
  assertSkirmishUnitReference,
  isSkirmishFamily,
  SKIRMISH_UNIT_FAMILIES,
} from '@/types/unit/CombatUnitFamily';

// =============================================================================
// Public Types
// =============================================================================

/** Side identifier mirroring the pickers' Player / Opponent split. */
export type SkirmishSide = 'player' | 'opponent';

/** Discrete map radius options accepted by the helper (per spec § 4.1). */
export const SUPPORTED_MAP_RADII = [5, 8, 12, 17] as const;
export type SupportedMapRadius = (typeof SUPPORTED_MAP_RADII)[number];

/**
 * One unit-and-pilot pairing per slot. The picker returns this shape
 * regardless of whether the underlying source is the canonical catalog
 * or a custom-vault entry — both expose `id`, `designation`, `tonnage`
 * and `bv`. `pilot` may be null while the user is still configuring;
 * the validator rejects the launch in that case.
 */
export interface ISkirmishUnitSelection {
  /** Unit id from `CanonicalUnitService` / vault */
  readonly unitId: string;
  /** Designation (chassis + variant) for error messages */
  readonly designation: string;
  /** Unit tonnage (display only) */
  readonly tonnage: number;
  /** Battle Value (display only, used by BV-imbalance warning) */
  readonly bv: number;
  /** Assigned pilot — null until user picks one */
  readonly pilot: ISkirmishPilotSelection | null;
}

/** Pilot snapshot — only the bits the engine needs at session start. */
export interface ISkirmishPilotSelection {
  readonly pilotId: string;
  readonly callsign: string;
  readonly gunnery: number;
  readonly piloting: number;
  /**
   * Explicit RPG Toughness numeric crew value. Legacy ability aliases named
   * "toughness" do not imply this value.
   */
  readonly rpgToughness?: number;
  /** Trusted assigned pilot SPA ids projected for combat state. */
  readonly abilities?: readonly string[];
  readonly designatedWeaponType?: string;
  readonly designatedWeaponCategory?: string;
  readonly designatedTargetId?: string;
  readonly designatedRangeBracket?: RangeBracket;
  readonly designatedEnvironment?: string;
  /** The gun Sandblaster was taken for; a pilot may be a specialist in another. */
  readonly designatedClusterWeaponType?: string;
  /** The kind of unit Human TRO was taken for. */
  readonly designatedUnitType?: SPAUnitType;
}

/** Per-side roster collected by the UI. */
export interface ISkirmishSideConfig {
  readonly units: readonly ISkirmishUnitSelection[];
}

/**
 * Full skirmish launch config — what the pre-battle page hands to
 * `buildFromSkirmishConfig`. Mirrors the spec's `ISkirmishLaunchConfig`
 * shape with explicit field names so a misconfigured payload throws a
 * helpful error rather than silently coercing.
 */
export interface ISkirmishLaunchConfig {
  readonly encounterId: string;
  readonly mapRadius: number;
  readonly terrainPreset: string;
  readonly player: ISkirmishSideConfig;
  readonly opponent: ISkirmishSideConfig;
  /** Turn limit (engine default 30 if omitted). */
  readonly turnLimit?: number;
  /** As `buildGameConfigFromEncounter` records them; elimination if omitted. */
  readonly victoryConditions?: readonly string[];
  /** The encounter's configured scenario flags, recorded verbatim. */
  readonly optionalRules?: readonly string[];
  /**
   * Explicit coordinate-authored represented minefields to seed into combat.
   * Abstract scenario modifiers must resolve to coordinates before launch.
   */
  readonly minefields?: Readonly<Record<string, IRepresentedMinefieldState>>;
}

/** Producer-owned inputs shared by the scaffold and the real launch. */
export interface ISkirmishLaunchOpening {
  /** The uint32 seed from `resolveSkirmishLaunchSeed`. */
  readonly seed: number;
  /** The launched map; its non-default terrain is recorded. */
  readonly grid: IHexGrid;
}

/** Recorded when a skirmish names no victory condition. */
export const SKIRMISH_VICTORY_CONDITIONS: readonly string[] = ['elimination'];

export { resolveBattleSeed as resolveSkirmishLaunchSeed } from './identitySeed';

// =============================================================================
// Validation
// =============================================================================

/**
 * Validate a config and throw a precise error string the UI can show.
 * Errors are intentionally human-readable so the toast / inline message
 * surface can pass them straight through.
 */
function validateSkirmishConfig(config: ISkirmishLaunchConfig): void {
  // Map radius must be one of the canonical sizes
  if (!(SUPPORTED_MAP_RADII as readonly number[]).includes(config.mapRadius)) {
    throw new Error(
      `Map radius ${config.mapRadius} not in supported set {${SUPPORTED_MAP_RADII.join(
        ', ',
      )}}`,
    );
  }

  // Each side must have at least one unit
  if (config.player.units.length === 0) {
    throw new Error('Player force is empty — pick at least one unit');
  }
  if (config.opponent.units.length === 0) {
    throw new Error('Opponent force is empty — pick at least one unit');
  }

  // Every unit must have a pilot assigned (spec § 3.4)
  for (const unit of [...config.player.units, ...config.opponent.units]) {
    assertSkirmishUnitReference(unit.unitId);
    if (!unit.pilot) {
      throw new Error(`Pilot required for unit ${unit.designation}`);
    }
  }
}

/**
 * Lightweight check the UI uses to decide whether the "Launch Skirmish"
 * button should be enabled. Returns either the first validation error
 * message or `null` when the config is good to launch.
 *
 * Reuses `validateSkirmishConfig` so the UI and the launch path stay in
 * lock-step — there is exactly one source of truth for "is this config
 * launchable?".
 */
export function getSkirmishConfigError(
  config: ISkirmishLaunchConfig,
): string | null {
  try {
    validateSkirmishConfig(config);
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : 'Invalid skirmish config';
  }
}

// =============================================================================
// Game Unit Construction
// =============================================================================

/**
 * Convert one picker selection into the engine's `IGameUnit` shape.
 *
 * Pilot must already be present — `validateSkirmishConfig` guarantees
 * this. Defaults the pilot skills to (4, 5) only as a defensive
 * fallback; the validator should have rejected before we get here.
 */
function toGameUnit(
  selection: ISkirmishUnitSelection,
  side: GameSide,
  index: number,
): IGameUnit {
  const pilot = selection.pilot;
  const pilotToughness =
    typeof pilot?.rpgToughness === 'number' &&
    Number.isFinite(pilot.rpgToughness)
      ? pilot.rpgToughness
      : undefined;
  return {
    id: `${side}-${index}-${selection.unitId}`,
    name: selection.designation,
    side,
    unitRef: selection.unitId,
    pilotRef: pilot?.pilotId ?? 'unknown-pilot',
    gunnery: pilot?.gunnery ?? 4,
    piloting: pilot?.piloting ?? 5,
    ...(pilotToughness !== undefined ? { pilotToughness } : {}),
    ...projectSkirmishPilotAbilities(pilot),
  };
}

// =============================================================================
// Public API
// =============================================================================

/**
 * Build a starting `IGameSession` from a skirmish launch config.
 *
 * Workflow:
 *   1. Validate the config (throws on missing pilot / bad radius).
 *   2. Build `IGameUnit[]` for both sides.
 *   3. Hand to `createGameSession`, which produces a session in
 *      `GameStatus.Setup`. Caller transitions it to `Active` via
 *      `startGame` once the engine takes over.
 *
 * @throws Error with a user-readable message when validation fails.
 *
 * Pass the launch `opening` so the scaffold records the same seed and map
 * terrain as the real session the caller builds from the same values.
 *
 * SCAFFOLD ONLY (per `extend-combat-seed-to-all-session-producers`): the
 * session this returns carries bare `IGameUnit` metadata whose derived state
 * has empty armor/structure. Its only production consumer
 * (`usePreBattleSkirmish.createInteractiveSkirmishSession`) extracts the
 * unit list and builds the REAL combat session through the
 * `InteractiveSession` constructor, which combat-seeds via
 * `gameUnitsWithAdaptedCombatSeeds`. Do not play this scaffold's derived
 * state directly — a new consumer that needs a playable session must seed
 * (see `packages/engine/src/engine/combatSeedDerivation.ts`).
 */
export function buildFromSkirmishConfig(
  config: ISkirmishLaunchConfig,
  opening?: ISkirmishLaunchOpening,
): IGameSession {
  validateSkirmishConfig(config);

  const playerUnits = config.player.units.map((selection, index) =>
    toGameUnit(selection, GameSide.Player, index),
  );
  const opponentUnits = config.opponent.units.map((selection, index) =>
    toGameUnit(selection, GameSide.Opponent, index),
  );

  const gameConfig: IGameConfig = {
    mapRadius: config.mapRadius,
    turnLimit: config.turnLimit ?? 30,
    victoryConditions: [
      ...(config.victoryConditions ?? SKIRMISH_VICTORY_CONDITIONS),
    ],
    optionalRules: [...(config.optionalRules ?? [])],
    ...(opening ? { seed: opening.seed } : {}),
  };

  return createGameSession(gameConfig, [...playerUnits, ...opponentUnits], {
    sequencedTurns: true,
    minefields: config.minefields,
    ...(opening ? { hexTerrain: seedHexTerrainFromGrid(opening.grid) } : {}),
  });
}

// =============================================================================
// Force Balance Helpers
// =============================================================================

/**
 * Compute the per-side BV totals — the UI uses this to display the
 * "Total BV imbalance" warning when one side has > 20% more BV.
 */
export function computeBvTotals(config: ISkirmishLaunchConfig): {
  player: number;
  opponent: number;
  imbalanceRatio: number;
} {
  const player = config.player.units.reduce((sum, u) => sum + u.bv, 0);
  const opponent = config.opponent.units.reduce((sum, u) => sum + u.bv, 0);
  const denom = Math.max(player, opponent);
  const imbalanceRatio = denom === 0 ? 0 : Math.abs(player - opponent) / denom;
  return { player, opponent, imbalanceRatio };
}
