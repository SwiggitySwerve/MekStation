import type {
  IAmmoSlotState,
  IAmmoConsumedPayload,
} from '@/types/gameplay/GameSessionInterfaces';

export type CASEProtectionLevel = 'none' | 'case' | 'case_ii';

export interface IAmmoConsumeResult {
  /** Updated ammo state (immutable) */
  readonly updatedAmmoState: Record<string, IAmmoSlotState>;
  /** The event payload to emit */
  readonly event: IAmmoConsumedPayload;
  /** Whether ammo was successfully consumed */
  readonly success: boolean;
}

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
