/**
 * Ammo Tracking Types
 * Type definitions for ammunition tracking, consumption, and explosion systems.
 */

import type {
  IAmmoSlotState,
  IAmmoConsumedPayload,
} from '@/types/gameplay/GameSessionInterfaces';

/**
 * CASE protection level for a location.
 */
export type CASEProtectionLevel = 'none' | 'case' | 'case_ii';

/**
 * Unit CASE configuration: maps locations to their CASE protection level.
 */
export type UnitCASEConfig = Partial<Record<string, CASEProtectionLevel>>;

/**
 * Result of consuming ammo.
 */
export interface IAmmoConsumeResult {
  /** Updated ammo state (immutable) */
  readonly updatedAmmoState: Record<string, IAmmoSlotState>;
  /** The event payload to emit */
  readonly event: IAmmoConsumedPayload;
  /** Whether ammo was successfully consumed */
  readonly success: boolean;
}

/**
 * Result of an ammo explosion.
 */
export interface IAmmoExplosionResult {
  /** Total explosion damage */
  readonly totalDamage: number;
  /** Location where explosion occurs */
  readonly location: string;
  /** CASE protection level at location */
  readonly caseProtection: CASEProtectionLevel;
  /** Whether the bin was destroyed */
  readonly binDestroyed: boolean;
  /** Updated ammo state with bin marked as destroyed */
  readonly updatedAmmoState: Record<string, IAmmoSlotState>;
  /** The bin that exploded */
  readonly binId: string;
  /** Weapon type of exploded ammo */
  readonly weaponType: string;
}
