/**
 * Gameplay Types Index
 * Export barrel for all gameplay-related types.
 */

// Ammo construction shape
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

export * from './PSRTriggerCodes';

// Combat Resolution
export * from './CombatInterfaces';
export * from './CombatProjectionInterfaces';

// Indirect Fire pipeline
export * from './IndirectFireInterfaces';

// Gameplay UI
export * from './GameplayUIInterfaces';

// Tactical Command system
export * from './TacticalCommandInterfaces';

// Tactical attack and movement intents
export * from './TacticalAttackIntentInterfaces';
export * from './TacticalMovementIntentInterfaces';

// Unit Sprite System (mech silhouettes + pip ring)
export * from './UnitSpriteTypes';

// Vehicle Combat Behavior
export * from './VehicleCombatInterfaces';

// Battle Armor Combat Behavior
export * from './BattleArmorCombatInterfaces';

// Per-type combat behavior state envelopes consumed by IUnitGameState.
export * from './CombatStateTypes';

export * from './UnitDestroyedCause';
