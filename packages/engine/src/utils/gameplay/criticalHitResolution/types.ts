import type { ActuatorType } from '@/types/construction/MechConfigurationSystem';
import type {
  CombatLocation,
  CriticalEffectType,
  ICriticalEffect,
} from '@/types/gameplay';
import type {
  IComponentDamageState,
  ICriticalHitResolvedPayload,
  IPilotHitPayload,
  IPSRTriggeredPayload,
  IUnitDestroyedPayload,
  IUnitGameState,
} from '@/types/gameplay/GameSessionInterfaces';

import type { ICriticalRollTarget } from './criticalRollModifier';

export type CriticalSlotComponentType =
  | 'engine'
  | 'gyro'
  | 'cockpit'
  | 'sensor'
  | 'life_support'
  | 'actuator'
  | 'weapon'
  | 'ammo'
  | 'heat_sink'
  | 'jump_jet'
  | 'equipment';

export interface ICriticalSlotEntry {
  readonly slotIndex: number;
  readonly componentType: CriticalSlotComponentType;
  readonly componentName: string;
  readonly destroyed: boolean;
  readonly missing?: boolean;
  readonly breached?: boolean;
  readonly actuatorType?: ActuatorType;
  readonly weaponId?: string;
  readonly ammoBinId?: string;
  /** The second bin of a superheavy slot; one critical hit destroys both. */
  readonly pairedAmmoBinId?: string;
  readonly hotLoaded?: boolean;
  /** A vibroblade the player has switched on. */
  readonly vibrobladeActive?: boolean;
  /** On a charged PPC and its capacitor, the PPC's id: a hit sets it off. */
  readonly chargedCapacitor?: string;
  readonly linkedCriticalWeaponId?: string;
  readonly linkedCriticalWeaponName?: string;
  readonly explosionDamage?: number;
  readonly explosionRequiresSecondaryEffects?: boolean;
}

export type CriticalSlotManifest = Readonly<
  Record<string, readonly ICriticalSlotEntry[]>
>;

export interface ICriticalHitDeterminationResult {
  readonly roll: { readonly dice: readonly number[]; readonly total: number };
  readonly criticalHits: number;
  readonly limbBlownOff: boolean;
  readonly headDestroyed: boolean;
}

export interface ICriticalHitApplicationResult {
  readonly slot: ICriticalSlotEntry;
  readonly effect: ICriticalEffect;
  readonly events: readonly CriticalHitEvent[];
  readonly updatedComponentDamage: IComponentDamageState;
  readonly slotDestroyed?: boolean;
  readonly secondaryCriticals?: number;
}

export interface ICriticalEffectOptions {
  readonly optionalRules?: readonly string[];
  readonly secondaryEffects?: boolean;
  /**
   * The slot went with a limb that was blown off. The log names it as missing,
   * not hit: it does not explode and no actuator asks for a roll (MegaMek
   * 48fcb2f64 Entity.java:13861-13940).
   */
  readonly goneWithLimb?: boolean;
  /** The hit cockpit has a second seat whose occupant is still alive. */
  readonly secondSeatAlive?: boolean;
  /** The hit unit's gyro; standard when left out. */
  readonly gyroType?: string;
}

export interface ICriticalEdgeOptions {
  /** The hit unit's gyro; standard when left out. */
  readonly gyroType?: string;
  readonly pilotAbilities?: readonly string[];
  readonly edgePointsRemaining?: number;
  readonly turn?: number;
  readonly unitId?: string;
  readonly criticalHitModifier?: number;
  readonly destroyedLocations?: readonly string[];
  /** No location when left out. */
  readonly lostThisPhase?: import('./phaseLosses').LostThisPhase;
  readonly optionalRules?: readonly string[];
  readonly secondaryEffects?: boolean;
  /** The hit unit's crew; one may have died without a hit on the cockpit. */
  readonly crewSeats?: IUnitGameState['crewSeats'];
}

/** The options of a whole critical roll. It needs the unit it strikes, so that
 * no cause of a critical can leave out what that unit adds. */
export interface ICriticalRollOptions extends ICriticalEdgeOptions {
  readonly target: ICriticalRollTarget;
  /** The armor struck, where that is not the front of the roll's location. */
  readonly struckLocation?: CombatLocation;
}

export interface ICriticalResolutionResult {
  readonly hits: readonly ICriticalHitApplicationResult[];
  readonly events: readonly CriticalHitEvent[];
  readonly updatedManifest: CriticalSlotManifest;
  readonly updatedComponentDamage: IComponentDamageState;
  readonly edgePointsRemaining?: number;
  readonly locationBlownOff: boolean;
  readonly headDestroyed: boolean;
  readonly unitDestroyed: boolean;
  readonly destructionCause?: 'engine_destroyed' | 'pilot_death';
}

export type CriticalHitEvent =
  | { type: 'critical_hit_resolved'; payload: ICriticalHitResolvedPayload }
  | { type: 'psr_triggered'; payload: IPSRTriggeredPayload }
  | { type: 'unit_destroyed'; payload: IUnitDestroyedPayload }
  | { type: 'pilot_hit'; payload: IPilotHitPayload };

export type {
  CombatLocation,
  CriticalEffectType,
  ICriticalEffect,
  IComponentDamageState,
};
