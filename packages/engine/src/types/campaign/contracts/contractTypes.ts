/**
 * Against the Bot (AtB) Contract Types and Definitions
 *
 * Defines 19 contract types organized into 4 groups (Garrison, Raid, Guerrilla, Special),
 * with operational tempo ranges.
 *
 * Based on MekHQ's AtB contract system.
 *
 * @module campaign/contracts/contractTypes
 */

// =============================================================================
// Contract Type Enum
// =============================================================================

/**
 * 19 Against the Bot contract types organized into 4 groups.
 *
 * Each type has an operational tempo range (multiplier on base pay) and
 * typical contract duration.
 *
 * @example
 * const type: AtBContractType = AtBContractType.GARRISON_DUTY;
 */
export enum AtBContractType {
  // Garrison Group (5 types) - defensive, low-intensity operations
  GARRISON_DUTY = 'garrison_duty',
  CADRE_DUTY = 'cadre_duty',
  SECURITY_DUTY = 'security_duty',
  RIOT_DUTY = 'riot_duty',
  RETAINER = 'retainer',

  // Raid Group (6 types) - offensive, short-duration operations
  DIVERSIONARY_RAID = 'diversionary_raid',
  OBJECTIVE_RAID = 'objective_raid',
  RECON_RAID = 'recon_raid',
  EXTRACTION_RAID = 'extraction_raid',
  ASSASSINATION = 'assassination',
  OBSERVATION_RAID = 'observation_raid',

  // Guerrilla Group (4 types) - long-duration, high-intensity operations
  GUERRILLA_WARFARE = 'guerrilla_warfare',
  ESPIONAGE = 'espionage',
  SABOTAGE = 'sabotage',
  TERRORISM = 'terrorism',

  // Special Group (4 types) - specialized operations
  PLANETARY_ASSAULT = 'planetary_assault',
  RELIEF_DUTY = 'relief_duty',
  PIRATE_HUNTING = 'pirate_hunting',
  MOLE_HUNTING = 'mole_hunting',
}

// =============================================================================
// Contract Group Type
// =============================================================================

/**
 * Contract groups for organizing contract types.
 *
 * @example
 * const group: ContractGroup = 'garrison';
 */
export type ContractGroup = 'garrison' | 'raid' | 'guerrilla' | 'special';

// =============================================================================
// Contract Type Definition Interface
// =============================================================================

/**
 * Definition of a contract type with operational parameters.
 *
 * @example
 * const def = CONTRACT_TYPE_DEFINITIONS[AtBContractType.GARRISON_DUTY];
 * logger.debug(def.name); // 'Garrison Duty'
 * logger.debug(def.opsTempo.min); // 1.0
 * logger.debug(def.opsTempo.max); // 1.0
 */
export interface IContractTypeDefinition {
  /** Display name of the contract type */
  readonly name: string;

  /** Contract group this type belongs to */
  readonly group: ContractGroup;

  /** Description of the contract type */
  readonly description: string;

  /** Typical contract duration in months */
  readonly durationMonths: number;

  /** Operational tempo range (pay multiplier) */
  readonly opsTempo: {
    readonly min: number;
    readonly max: number;
  };
}

// =============================================================================
// Contract Type Definitions
// =============================================================================

/**
 * Complete definitions for all 19 contract types.
 *
 * Organized by group for easy lookup and filtering.
 *
 * @example
 * const garrison = Object.entries(CONTRACT_TYPE_DEFINITIONS)
 *   .filter(([_, def]) => def.group === 'garrison')
 *   .map(([type, def]) => ({ type, ...def }));
 */
export const CONTRACT_TYPE_DEFINITIONS: Record<
  AtBContractType,
  IContractTypeDefinition
> = {
  // =========================================================================
  // Garrison Group (5 types)
  // =========================================================================

  [AtBContractType.GARRISON_DUTY]: {
    name: 'Garrison Duty',
    group: 'garrison',
    description: 'Defend a fixed position or installation',
    durationMonths: 18,
    opsTempo: { min: 1.0, max: 1.0 },
  },

  [AtBContractType.CADRE_DUTY]: {
    name: 'Cadre Duty',
    group: 'garrison',
    description: 'Train and mentor local forces',
    durationMonths: 12,
    opsTempo: { min: 0.8, max: 0.8 },
  },

  [AtBContractType.SECURITY_DUTY]: {
    name: 'Security Duty',
    group: 'garrison',
    description: 'Provide security for a location or convoy',
    durationMonths: 6,
    opsTempo: { min: 1.2, max: 1.2 },
  },

  [AtBContractType.RIOT_DUTY]: {
    name: 'Riot Duty',
    group: 'garrison',
    description: 'Suppress civil unrest and maintain order',
    durationMonths: 4,
    opsTempo: { min: 1.0, max: 1.0 },
  },

  [AtBContractType.RETAINER]: {
    name: 'Retainer',
    group: 'garrison',
    description: 'Maintain readiness on standby',
    durationMonths: 12,
    opsTempo: { min: 1.3, max: 1.3 },
  },

  // =========================================================================
  // Raid Group (6 types)
  // =========================================================================

  [AtBContractType.DIVERSIONARY_RAID]: {
    name: 'Diversionary Raid',
    group: 'raid',
    description: 'Conduct a raid to distract enemy forces',
    durationMonths: 3,
    opsTempo: { min: 1.8, max: 1.8 },
  },

  [AtBContractType.OBJECTIVE_RAID]: {
    name: 'Objective Raid',
    group: 'raid',
    description: 'Raid to capture or destroy a specific objective',
    durationMonths: 3,
    opsTempo: { min: 1.6, max: 1.6 },
  },

  [AtBContractType.RECON_RAID]: {
    name: 'Recon Raid',
    group: 'raid',
    description: 'Conduct reconnaissance in force',
    durationMonths: 3,
    opsTempo: { min: 1.6, max: 1.6 },
  },

  [AtBContractType.EXTRACTION_RAID]: {
    name: 'Extraction Raid',
    group: 'raid',
    description: 'Raid to extract personnel or assets',
    durationMonths: 3,
    opsTempo: { min: 1.6, max: 1.6 },
  },

  [AtBContractType.ASSASSINATION]: {
    name: 'Assassination',
    group: 'raid',
    description: 'Eliminate a high-value target',
    durationMonths: 3,
    opsTempo: { min: 1.9, max: 1.9 },
  },

  [AtBContractType.OBSERVATION_RAID]: {
    name: 'Observation Raid',
    group: 'raid',
    description: 'Raid to observe and report on enemy activity',
    durationMonths: 3,
    opsTempo: { min: 1.6, max: 1.6 },
  },

  // =========================================================================
  // Guerrilla Group (4 types)
  // =========================================================================

  [AtBContractType.GUERRILLA_WARFARE]: {
    name: 'Guerrilla Warfare',
    group: 'guerrilla',
    description: 'Conduct sustained guerrilla operations',
    durationMonths: 24,
    opsTempo: { min: 2.1, max: 2.1 },
  },

  [AtBContractType.ESPIONAGE]: {
    name: 'Espionage',
    group: 'guerrilla',
    description: 'Gather intelligence through covert operations',
    durationMonths: 12,
    opsTempo: { min: 2.4, max: 2.4 },
  },

  [AtBContractType.SABOTAGE]: {
    name: 'Sabotage',
    group: 'guerrilla',
    description: 'Conduct sabotage operations against enemy infrastructure',
    durationMonths: 24,
    opsTempo: { min: 2.4, max: 2.4 },
  },

  [AtBContractType.TERRORISM]: {
    name: 'Terrorism',
    group: 'guerrilla',
    description: 'Conduct terror operations to demoralize enemy',
    durationMonths: 3,
    opsTempo: { min: 1.9, max: 1.9 },
  },

  // =========================================================================
  // Special Group (4 types)
  // =========================================================================

  [AtBContractType.PLANETARY_ASSAULT]: {
    name: 'Planetary Assault',
    group: 'special',
    description: 'Conduct a large-scale planetary assault',
    durationMonths: 9,
    opsTempo: { min: 1.5, max: 1.5 },
  },

  [AtBContractType.RELIEF_DUTY]: {
    name: 'Relief Duty',
    group: 'special',
    description: 'Provide relief and humanitarian assistance',
    durationMonths: 9,
    opsTempo: { min: 1.4, max: 1.4 },
  },

  [AtBContractType.PIRATE_HUNTING]: {
    name: 'Pirate Hunting',
    group: 'special',
    description: 'Hunt and eliminate pirate forces',
    durationMonths: 6,
    opsTempo: { min: 1.0, max: 1.0 },
  },

  [AtBContractType.MOLE_HUNTING]: {
    name: 'Mole Hunting',
    group: 'special',
    description: 'Hunt and eliminate infiltrators and saboteurs',
    durationMonths: 6,
    opsTempo: { min: 1.2, max: 1.2 },
  },
};

// =============================================================================
// Helper Functions
// =============================================================================

/**
 * Gets all contract types in a specific group.
 *
 * @param group - The contract group to filter by
 * @returns Array of contract types in the group
 *
 * @example
 * const garrisonTypes = getContractTypesByGroup('garrison');
 * // Returns: [GARRISON_DUTY, CADRE_DUTY, SECURITY_DUTY, RIOT_DUTY, RETAINER]
 */
export function getContractTypesByGroup(
  group: ContractGroup,
): AtBContractType[] {
  return Object.entries(CONTRACT_TYPE_DEFINITIONS)
    .filter(([_, def]) => def.group === group)
    .map(([type]) => type as AtBContractType);
}
