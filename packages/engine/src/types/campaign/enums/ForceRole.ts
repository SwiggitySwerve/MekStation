/**
 * ForceRole - Campaign force role enumeration
 * Defines the role/mission type of a military force.
 */

/**
 * Military force role (mission purpose)
 */
export enum ForceRole {
  STANDARD = 'Standard',

  /** Support force (logistics, medical, etc.) */
  SUPPORT = 'Support',

  CONVOY = 'Convoy',

  SECURITY = 'Security',

  RECON = 'Reconnaissance',

  STRIKE = 'Strike',

  RESERVE = 'Reserve',

  MIXED = 'Mixed',
}
