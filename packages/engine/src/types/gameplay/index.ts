/**
 * Gameplay Types Index
 * Export barrel for all gameplay-related types.
 */

// Ammo construction shape (single source-of-truth, PR6 collapse)
export * from './AmmoTypes';

// Hex Grid System
export * from './HexGridInterfaces';

// Terrain System
export {
  CoverLevel,
  TerrainType,
  type IGeneratedMap,
  type IHexTerrain,
  type ITerrainFeature,
  type ITerrainProperties,
} from './TerrainTypes';
export * from './TerrainProperties';

export * from './EnvironmentalConditions';

// Game Session Core
export * from './GameSessionInterfaces';
export * from './GameLobbyInterfaces';

// PSR trigger codes (PR E: lifted to its own module to avoid cycle
// between GameSessionInterfaces and pilotingSkillRolls/types).
export * from './PSRTriggerCodes';

// Combat Resolution
export * from './CombatInterfaces';
export * from './CombatProjectionInterfaces';

// Indirect Fire pipeline (extracted from CombatInterfaces.ts — PR-types-split G9)
export * from './IndirectFireInterfaces';

// Gameplay UI
export * from './GameplayUIInterfaces';

// Tactical Command system (Wave 7.2 PR-D)
export * from './TacticalCommandInterfaces';

// Tactical Movement Intent (intent-first movement composer — design D5)
export * from './TacticalAttackIntentInterfaces';
export * from './TacticalMovementIntentInterfaces';

// Unit Sprite System (Phase 7 visual layer — mech silhouettes + pip ring)
export * from './UnitSpriteTypes';

// Vehicle Combat Behavior
export * from './VehicleCombatInterfaces';

// Battle Armor Combat Behavior
export * from './BattleArmorCombatInterfaces';

// Per-type combat behavior state envelopes consumed by IUnitGameState.
export * from './CombatStateTypes';

export * from './UnitDestroyedCause';
