/**
 * Game session status and aggregate event payloads
 */

import type { MechCrewRole } from '@/types/pilot/MechCrewType';
import type { ObjectiveSide } from '@/types/scenario/ScenarioInterfaces';

import type {
  ILegAttackPayload,
  ILegAttackResolvedPayload,
  IMimeticBonusPayload,
  IVibroClawAttackResolvedPayload,
  ISquadEliminatedPayload,
  IStealthBonusPayload,
  ISwarmAttachedPayload,
  ISwarmDamagePayload,
  ISwarmDismountedPayload,
  ITrooperKilledPayload,
} from './BattleArmorCombatInterfaces';
import type { FogDetail } from './FogView';
import type {
  IAttackDeclaredPayload,
  IAttackInvalidPayload,
  IAttackResolvedPayload,
  IAmmoExplosionPayload,
  IHeatPayload,
  IAttacksRevealedPayload,
  IPhysicalAttackDeclaredPayload,
  IPhysicalAttackResolvedPayload,
  IPhysicalDisplacement,
  IPilotHitPayload,
  IPSRResolvedPayload,
  IPSRTriggeredPayload,
  IRedactedAttackResolvedPayload,
  IRedactedUnitDestroyedPayload,
  IUnitDestroyedPayload,
  IUnitFellPayload,
  IUnitStoodPayload,
  IUnitStuckPayload,
  IDamageAppliedPayload,
  ICriticalHitResolvedPayload,
} from './GameSessionAttackEvents';
import type {
  GameSide,
  IGameEventBase,
  MoraleLevel,
} from './GameSessionCoreTypes';
import type {
  IGroundObjectDroppedPayload,
  IGroundObjectPickedUpPayload,
} from './GameSessionGroundObjectEvents';
import type {
  IArtilleryFiredPayload,
  IHexAttackDeclaredPayload,
  IHexAttackResolvedPayload,
} from './GameSessionHexAttackEvents';
import type {
  IGameCreatedPayload,
  IGameEndedPayload,
  IGameStartedPayload,
  IInitiativeOrderSetPayload,
  IInitiativeRolledPayload,
  IPhaseChangedPayload,
  ITurnEndedPayload,
  ITurnStartedPayload,
} from './GameSessionLifecycleEvents';
import type {
  IFacingChangedPayload,
  IStealthArmorSwitchedPayload,
  IC3NetworkChosenPayload,
  IUnitOrderGivenPayload,
  IAttackLockedPayload,
  IMovementDeclaredPayload,
  IMovementInterruptedPayload,
  IMovementInvalidPayload,
  IMovementLockedPayload,
  IRuntimeMovementStateChangedPayload,
} from './GameSessionMovementEvents';
import type {
  IObjectiveCapturedPayload,
  IObjectiveLostPayload,
  IObjectiveProgressPayload,
  IVictoryPointsScoredPayload,
  IVictoryProposalChangedPayload,
} from './GameSessionObjectiveEvents';
import type {
  IComponentDamageState,
  INarcPodType,
  IRepresentedMinefieldState,
  IUnitGameState,
} from './GameSessionStateTypes';
import type { Facing } from './HexGridInterfaces';
import type { IHexCoordinate } from './HexGridInterfaces';
// Indirect-fire dispatch events.
import type {
  IIndirectFireForwardObserverPayload,
  IIndirectFireNarcOverridePayload,
  IIndirectFireSpotterLostPayload,
  IIndirectFireSpotterSelectedPayload,
} from './IndirectFireInterfaces';

export interface IShutdownCheckPayload {
  readonly unitId: string;
  readonly heatLevel: number;
  readonly targetNumber: number;
  readonly roll: number;
  readonly shutdownOccurred: boolean;
  /**
   * `true` when `heatLevel >= 30` so consumers can distinguish auto-shutdown
   * (no roll possible) from a 14-29 heat shutdown check that the pilot was
   * given a chance to avoid. Optional for events recorded before it existed.
   */
  readonly automatic?: boolean;
  /** The two d6 that compose `roll`. OPTIONAL. */
  readonly rolls?: readonly number[];
}

/**
 * Emitted when a unit's heat crosses one of the canonical Total Warfare
 * thresholds (5 / 8 / 13 / 14 / 15 / 17 / 19 / 23 / 24 / 25 / 28 / 30). The
 * runner emits one event per threshold the unit's NEW heat meets, in ascending
 * threshold order, so consumers can render every effect that just became
 * active.
 *
 * `effect` is a coarse classification (movement penalty, attack
 * penalty, shutdown gates, pilot heat damage, ammo-explosion warning)
 * that maps to several thresholds — UI / replay layers can show the
 * exact threshold via the `threshold` field.
 *
 * Heat 0 emits NOTHING — the runner skips this event when no
 * threshold was met. `HeatGenerated` and `HeatDissipated` still fire
 * unconditionally (per spec scenario "Heat phase events fire even
 * when heat is zero").
 */
export interface IHeatEffectAppliedPayload {
  readonly unitId: string;
  /** Heat threshold met by the unit's new total. */
  readonly threshold: number;
  /**
   * Coarse effect classification.
   *
   *   - `'movement_penalty'` — heat ≥ 5 (MP reduction starts).
   *   - `'attack_penalty'` — heat ≥ 8 / 13 / 17 / 24 (to-hit modifier).
   *   - `'shutdown_check'` — heat ≥ 14 (avoidable shutdown).
   *   - `'shutdown'` — heat ≥ 30 (auto-shutdown).
   *   - `'pilot_damage'` — heat ≥ 15 (pilot heat damage with life
   *     support hit).
   *   - `'ammo_explosion_risk'` — heat ≥ 19 / 23 / 28 (ammo cookoff
   *     check).
   */
  readonly effect:
    | 'movement_penalty'
    | 'attack_penalty'
    | 'shutdown_check'
    | 'shutdown'
    | 'pilot_damage'
    | 'ammo_explosion_risk';
  /** Unit's current heat level when the effect applied. */
  readonly heatLevel: number;
}

export interface IStartupAttemptPayload {
  readonly unitId: string;
  readonly targetNumber: number;
  readonly roll: number;
  readonly success: boolean;
  /** The two d6 that compose `roll`. OPTIONAL. */
  readonly rolls?: readonly number[];
}

/** A knocked-out pilot's roll to come to, at the end of a turn. */
export interface IPilotWakeUpRolledPayload {
  readonly unitId: string;
  readonly targetNumber: number;
  readonly roll: number;
  readonly awake: boolean;
  /** Of a crew of several: the one who rolled. */
  readonly crewRole?: MechCrewRole;
}

/** The one roll of a phase to stay conscious (see `coreConsciousness.ts`). */
export interface IConsciousnessRolledPayload {
  readonly unitId: string;
  readonly targetNumber: number;
  readonly roll: number;
  readonly awake: boolean;
  /** Of a crew of several: the one who rolled. */
  readonly crewRole?: MechCrewRole;
  /** The failed roll that a point of Edge replaced by `roll`. */
  readonly edgeSupersededRoll?: number;
  readonly edgeTrigger?: string;
  readonly edgePointsRemaining?: number;
}

export interface ICommandResultPublishedPayload {
  readonly source: 'host-command' | 'host-gm-intervention';
  readonly result: unknown;
  readonly publicSummary: string;
}

export interface IAmmoConsumedPayload {
  readonly unitId: string;
  readonly binId: string;
  readonly weaponType: string;
  readonly roundsConsumed: number;
  readonly roundsRemaining: number;
}

export interface IAMSInterceptionPayload {
  readonly defenderId: string;
  readonly targetId: string;
  readonly attackerId: string;
  readonly incomingWeaponId: string;
  readonly amsWeaponId: string;
  /** With `attack-value` the projectiles are points of damage. */
  readonly resolution: 'cluster-table' | 'single-missile' | 'attack-value';
  readonly incomingProjectiles: number;
  readonly projectilesIntercepted: number;
  readonly projectilesRemaining: number;
  readonly ammoConsumed: number;
  readonly roll: readonly number[];
  readonly clusterRoll?: number;
  readonly clusterModifier?: number;
  readonly modifiedClusterRoll?: number;
  /** Heat the defender takes for this shot; older events charged none. */
  readonly heat?: number;
  readonly ammoBinId?: string;
  readonly ammoRemaining?: number;
}

/** The defender's own part of an interception whose shooter is hidden by fog. */
export type IRedactedAMSInterceptionPayload = Pick<
  IAMSInterceptionPayload,
  | 'defenderId'
  | 'targetId'
  | 'amsWeaponId'
  | 'projectilesIntercepted'
  | 'ammoConsumed'
  | 'roll'
  | 'ammoBinId'
  | 'ammoRemaining'
>;

export interface IDesignatorMarkerAppliedPayload {
  readonly attackerId: string;
  readonly targetId: string;
  readonly weaponId: string;
  readonly marker: 'inarc' | 'narc' | 'tag';
  readonly podType?: INarcPodType;
  readonly persistent: boolean;
  readonly turn: number;
  readonly location?: string;
  readonly teamId?: string;
  /** A pod that counts from the next turn. Absent: the mark counts at once. */
  readonly fromNextTurn?: boolean;
}

/**
 * An autocannon jammed as it fired, its crew rolled to clear it, or Edge
 * rolled a jam or a RISC module's blast again.
 */
export interface IWeaponJamChangedPayload {
  readonly unitId: string;
  readonly weaponId: string;
  readonly weaponName: string;
  /** Whether the gun is jammed now. */
  readonly jammed: boolean;
  /** The attack roll that jammed it, the crew's roll or the Edge roll. */
  readonly roll: number;
  /** What the crew needed; absent for the jam itself. */
  readonly targetNumber?: number;
  readonly edgeTrigger?: string;
  readonly edgePointsRemaining?: number;
}

/**
 * A unit declared source-backed target spotting for indirect fire. Mirrors
 * MegaMek SpotAction's entity id + target id pair while keeping the state
 * change replayable in MekStation's event log.
 */
export interface ISpottingDeclaredPayload {
  readonly unitId: string;
  readonly targetId: string;
  readonly turn: number;
  /**
   * The spotter may still fire this phase. Absent from older records, where
   * spotting ended the unit's fire.
   */
  readonly mayFire?: true;
}

/**
 * A location's internal structure has reached zero. `cascadedTo` is set when
 * the destruction triggered a linked-location destruction (e.g., LT destroyed →
 * LA also destroyed).
 *
 * `viaTransfer` distinguishes direct destruction (`false` — the shot landed on
 * this location and zeroed armor + structure) from cascade destruction (`true`
 * — residual damage flowed in from a previous destroyed location in the
 * transfer chain). Optional for events recorded before it existed;
 * new `weaponAttack.ts` emissions always populate it.
 */
export interface ILocationDestroyedPayload {
  readonly unitId: string;
  readonly location: string;
  readonly cascadedTo?: string;
  readonly viaTransfer?: boolean;
  /**
   * An arm, leg or head blown off whole, whatever it had left. Absent on a head
   * in older records.
   */
  readonly blownOff?: true;
}

/**
 * A hull breach, or with `held` one that Edge rolled away. The roll is absent
 * when bare armor or a lost arm settled it.
 */
export interface ILocationBreachedPayload {
  readonly unitId: string;
  readonly location: string;
  readonly roll?: number;
  readonly target?: number;
  /** Present when Edge replaced a first roll that breached the hull. */
  readonly edgeTrigger?: string;
  readonly edgePointsRemaining?: number;
  readonly edgeSupersededRoll?: number;
  /** The second roll kept the location whole: only the point is gone. */
  readonly held?: true;
}

/**
 * Damage has transferred from a destroyed `fromLocation` to its canonical
 * `toLocation`. Multiple events may fire in sequence for a single shot (arm →
 * side torso → center torso, etc.).
 */
export interface ITransferDamagePayload {
  readonly unitId: string;
  readonly fromLocation: string;
  readonly toLocation: string;
  readonly damage: number;
}

/**
 * A critical-hit roll destroyed a specific component at `slotIndex` in
 * `location`. `componentType` names the broad class (engine / gyro / weapon /
 * heat sink / etc.) so UI consumers can pick the right icon without parsing
 * `componentName`.
 */
export interface IComponentDestroyedPayload {
  readonly unitId: string;
  readonly location: string;
  readonly componentType: string;
  readonly slotIndex: number;
  readonly componentName?: string;
  readonly ammoBinId?: string;
}

/**
 * `CriticalHit` event payload.
 *
 * The runner emits one `CriticalHit` per resolved critical-hit slot (carrying
 * `component`, `count: 1`, `location`, plus the attacker id as `sourceUnitId`).
 * Legacy session-side emitters that surface crits per component may continue to
 * emit the same shape — the payload's `component` and `count` fields are both
 * optional so either producer's omission stays compatible.
 */
export interface ICriticalHitPayload {
  readonly unitId: string;
  readonly location: string;
  /** Attacker unit id. Optional for synthesized / replay-only events. */
  readonly sourceUnitId?: string;
  /**
   * Component class destroyed by the crit (`engine` / `gyro` / `weapon`
   * / `actuator` / `heat_sink` / `ammo` / `cockpit` / `sensor` /
   * `life_support` / `jump_jet`). Required for legacy
   * `KeyMomentDetector.processCriticalHit` consumers; the runner P3
   * emitter populates it as well so the detector keeps working without
   * a switch to `CriticalHitResolved`.
   */
  readonly component?: string;
  /**
   * Number of crit-roll outcomes assigned to this location. The runner
   * emits one event per resolved slot with `count: 1` per spec
   * scenario "Gyro destruction event chain"; multi-slot crits (rolls
   * 10+) produce multiple events with the same `count: 1` rather than
   * a single `count: N` event so the per-slot causal chain stays
   * one-event-per-component.
   */
  readonly count?: number;
}

/** A side of the map that a unit withdraws over. */
export type MapEdge = 'north' | 'south' | 'east' | 'west';

/**
 * Bot-controlled unit has crossed its retreat threshold and committed to
 * disengage. Carries the resolved concrete edge so subsequent move scoring (via
 * `scoreRetreatMove`) can compute progress toward it. `reason` distinguishes
 * structural-loss triggers from through-armor-crit triggers for replay / UI
 * consumers.
 */
export interface IRetreatTriggeredPayload {
  readonly unitId: string;
  readonly edge: MapEdge;
  /** Battles before December 2026 name the two reasons used until then. */
  readonly reason:
    | 'crippled'
    | 'air_support_over'
    | 'structural_threshold'
    | 'vital_crit';
}

/**
 * A retreating bot unit has reached a hex on its locked `retreatTargetEdge`.
 * The unit withdraws from the battlefield — victory-check treats it as
 * no-longer-participating but post-battle summaries can distinguish withdrawal
 * from combat destruction via the `hasRetreated` flag on `IUnitGameState`.
 * `turn` is the game turn on which the retreat completed, for replay consumers.
 */
export interface IUnitRetreatedPayload {
  readonly unitId: string;
  readonly retreatEdge: MapEdge;
  readonly turn: number;
  /**
   * The fleeing unit that carried this squad off the map while it swarmed it:
   * the squad is captured (MegaMek 48fcb2f64, TWGameManager.java:6411-6432).
   */
  readonly capturedBy?: string;
}

/** The hex a reinforcement is to arrive in; null leaves it to the rule. */
export interface IArrivalHexChosenPayload {
  readonly unitId: string;
  readonly hex: IHexCoordinate | null;
  /**
   * The unit is due and could not take the hex, so the rule places it. Told
   * here and not with the arrival, which others see too.
   */
  readonly taken?: true;
}

/** `UnitArrived` payload: a reinforcement stands on its side's edge. */
export interface IUnitArrivedPayload {
  readonly unitId: string;
  readonly position: IHexCoordinate;
  readonly facing: Facing;
  readonly turn: number;
}

/** `UnitBoarded` payload: `room` is an index into the carrier's rooms. */
export interface IUnitBoardedPayload {
  readonly unitId: string;
  readonly carrierId: string;
  readonly room: number;
  /** What it takes of that room for as long as it is aboard. */
  readonly space: number;
  readonly turn: number;
}

/** `UnitGotOff` payload: where the unit stands now. */
export interface IUnitGotOffPayload {
  readonly unitId: string;
  readonly carrierId: string;
  readonly position: IHexCoordinate;
  readonly facing: Facing;
  readonly turn: number;
  /** The die that let it out of its destroyed carrier; absent for an order. */
  readonly escapeRoll?: number;
}

/**
 * `UnitWentBelow` payload: what anybody sees who watches the unit go in. The
 * same order records the rest as `TunnelExitChosen`, never one without the
 * other.
 */
export interface IUnitWentBelowPayload {
  readonly unitId: string;
  readonly tunnelId: string;
  readonly entrance: IHexCoordinate;
}

/** `TunnelExitChosen` payload: its side's own until the battle is over. */
export interface ITunnelExitChosenPayload {
  readonly unitId: string;
  /** The entrance it comes up at, if that stands and has room then. */
  readonly exit: IHexCoordinate;
  /** The turn at whose end it comes up. */
  readonly due: number;
}

/** `UnitCameUp` payload: where the unit stands now. */
export interface IUnitCameUpPayload {
  readonly unitId: string;
  readonly position: IHexCoordinate;
  readonly facing: Facing;
  readonly turn: number;
}

/**
 * Pilot ejection removes a unit from active combat without damaging the
 * chassis. Reducers keep armor/structure intact and leave `destroyed=false`.
 */
export interface IUnitEjectedPayload {
  readonly unitId: string;
  readonly turn: number;
  readonly reason:
    | 'player_declared'
    | 'automatic'
    | 'forced'
    | 'pilot_survival';
  /** The piloting roll to leave unhurt; absent for a crew that climbs out. */
  readonly targetNumber?: number;
  readonly roll?: number;
  /** Present when Edge replaced a failed roll. */
  readonly edgeTrigger?: string;
  readonly edgePointsRemaining?: number;
  readonly edgeSupersededRoll?: number;
}

export interface INeuralInterfaceStateChangedPayload {
  readonly unitId: string;
  readonly active: boolean;
  readonly turn: number;
  readonly reason:
    | 'scenario_setup'
    | 'pilot_jacked_in'
    | 'pilot_jacked_out'
    | 'shutdown'
    | 'manual_adjustment'
    | 'test_fixture';
}

/**
 * Emitted when a vehicle hit triggers a motive-damage roll. Carries the
 * consumed 2d6, the severity outcome, and the resulting MP penalty.
 */
export interface IMotiveDamagedPayload {
  readonly unitId: string;
  readonly severity: 'none' | 'minor' | 'moderate' | 'heavy' | 'immobilized';
  readonly mpPenalty: number;
  /**
   * The two d6 that compose the motive roll (same convention as the
   * existing PSR / crit events).
   */
  readonly rolls?: readonly number[];
}

/**
 * Emitted after motive damage has been applied to the running combat state.
 * Consumers such as the move pathfinder use this to invalidate cached
 * reachability.
 */
export interface IMotivePenaltyAppliedPayload {
  readonly unitId: string;
  readonly previousCruiseMP: number;
  readonly newCruiseMP: number;
  readonly newFlankMP: number;
}

/**
 * Vehicle has become immobilized
 * (natural 12, Wheeled/Hover "heavy" aggravation, rotor kill, or two
 * engine hits).
 */
export interface IVehicleImmobilizedPayload {
  readonly unitId: string;
  readonly cause:
    | 'motive_roll'
    | 'aggravation'
    | 'rotor_destroyed'
    | 'engine_destroyed'
    | 'crew_killed';
}

/**
 * A vehicle turret has been locked (either primary or secondary). A locked
 * turret fires in the chassis Front arc only.
 */
export interface ITurretLockedPayload {
  readonly unitId: string;
  readonly secondary: boolean;
}

/**
 * Crew Stunned crit effect. The vehicle skips `phasesStunned` upcoming phases
 * (movement + weapon).
 */
export interface IVehicleCrewStunnedPayload {
  readonly unitId: string;
  readonly phasesStunned: number;
}

/**
 * VTOL rotor damage triggered a crash check. Carries the altitude at the
 * trigger time and the resulting fall damage.
 *
 * Battles recorded before `result` existed reported 10 × altitude and applied
 * none of it; their events still change nothing.
 */
export interface IVTOLCrashCheckPayload {
  readonly unitId: string;
  readonly altitude: number;
  readonly fallDamage: number;
  /** The unit crashed, came down safely, or only lost height. */
  readonly result?: 'crashed' | 'landed' | 'dropped';
  readonly altitudeAfter?: number;
  /** The driving roll that decided it; a crash without a roll has neither. */
  readonly targetNumber?: number;
  readonly roll?: number;
  /** Facing after a crash turned the unit. */
  readonly facing?: Facing;
}

/**
 * Emitted when a side's in-battle `battleMorale` changes. The shift is a
 * deterministic, pure function of the combat-event log, so replaying the log
 * reconstructs morale exactly. `cause` is a short human-readable label for
 * replay / UI consumers (e.g. `'enemy unit destroyed'`).
 */
export interface IMoraleShiftedPayload {
  readonly side: GameSide;
  readonly from: MoraleLevel;
  readonly to: MoraleLevel;
  readonly cause: string;
  readonly turn: number;
}

/**
 * Emitted when a unit is flagged to withdraw. `declaredBy: 'player'` is a
 * human-declared withdrawal; `declaredBy: 'forced'` is the Forced Withdrawal
 * rule auto-withdrawing the unit. `edge` is the map edge the unit will head
 * toward and exit via the existing `UnitRetreated` machinery.
 */
export interface IWithdrawalDeclaredPayload {
  readonly unitId: string;
  readonly edge: MapEdge;
  readonly declaredBy: 'player' | 'forced';
  readonly turn: number;
}

/**
 * Emitted by the end-of-phase Forced Withdrawal check for each unit it compels
 * to withdraw. `reason` distinguishes a broken-side-morale trigger from a
 * crippled-unit trigger. Always paired with a `WithdrawalDeclared` event
 * (`declaredBy: 'forced'`) for the same unit.
 */
export interface IForcedWithdrawalTriggeredPayload {
  readonly unitId: string;
  readonly reason: 'morale-broken' | 'crippled';
  readonly turn: number;
}

/**
 * The exact values a game master set in the battle. It carries no reason or note:
 * every player receives the event, and the GM's reason stays in the GM ledger.
 */
export type IGmCorrectionAppliedPayload =
  | {
      readonly family: 'heat';
      readonly unitId: string;
      readonly heat: number;
    }
  | {
      readonly family: 'position-facing';
      readonly unitId: string;
      readonly position: IHexCoordinate;
      readonly facing: Facing;
      readonly secondaryFacing: Facing;
    }
  | {
      /** Armor and structure left at one location. No structure: it is lost. */
      readonly family: 'damage';
      readonly unitId: string;
      readonly location: string;
      readonly armor: number;
      readonly structure: number;
    }
  | {
      /** Rounds left in one ammunition bin of the unit. */
      readonly family: 'ammo';
      readonly unitId: string;
      readonly binId: string;
      readonly remainingRounds: number;
    }
  | {
      /** The side that won initiative this turn and the side that moves first. */
      readonly family: 'initiative';
      readonly winner: GameSide;
      readonly firstMover: GameSide;
    }
  | {
      /** The unit leaves the battle alive and counts as recovered. */
      readonly family: 'rescue';
      readonly unitId: string;
    }
  | {
      readonly family: 'objective';
      readonly objectiveId: string;
      readonly controlSide: ObjectiveSide;
      readonly holdProgress: number;
    }
  | {
      /**
       * One attack of the turn ruled to have done something else. The event of
       * the attack stays as it was rolled; `changes` holds the values the
       * target has from here on.
       */
      readonly family: 'attack';
      /** The target. */
      readonly unitId: string;
      readonly attackerId: string;
      /** The sequence of the event that recorded the attack. */
      readonly attackSequence: number;
      readonly weaponId?: string;
      /** The kind of a physical attack, which has no weapon. */
      readonly attackType?: string;
      readonly hit: boolean;
      /** The first location hit, and all the points lost. */
      readonly location?: string;
      readonly damage?: number;
      /** Each location's share, when there is more than one. */
      readonly groups?: readonly {
        readonly location: string;
        readonly damage: number;
      }[];
      /**
       * What the attack counted for until this ruling. Absent in battles
       * recorded before it was kept.
       */
      readonly was?: {
        readonly hit: boolean;
        readonly location?: string;
        readonly damage?: number;
        readonly groups?: readonly {
          readonly location: string;
          readonly damage: number;
        }[];
      };
      readonly changes: readonly {
        readonly location: string;
        readonly armor: number;
        readonly structure: number;
      }[];
    }
  | {
      /**
       * One critical hit taken back, so that what it destroyed works again.
       * The event of the hit stays as it was rolled; the rest holds the values
       * the unit has from here on, where they change.
       */
      readonly family: 'equipment';
      readonly unitId: string;
      /** The sequence of the event that recorded the hit. */
      readonly hitSequence: number;
      readonly location: string;
      readonly componentName: string;
      readonly componentDamage: Partial<
        Pick<
          IComponentDamageState,
          | 'engineHits'
          | 'gyroHits'
          | 'sensorHits'
          | 'lifeSupport'
          | 'actuators'
          | 'actuatorsByLocation'
          | 'weaponsDestroyed'
          | 'heatSinksDestroyed'
          | 'jumpJetsDestroyed'
          | 'superCooledMyomerHits'
          | 'emergencyCoolantSystemDamaged'
          | 'playtestAutocannonFirstCrits'
          | 'breachedLocations'
          | 'vehicleCriticalsByLocation'
        >
      >;
      readonly gear: Partial<
        Pick<
          IUnitGameState,
          | 'destroyedEquipment'
          | 'destroyedArtemisFcs'
          | 'leftArmHasClaw'
          | 'rightArmHasClaw'
          | 'leftArmHasTalons'
          | 'rightArmHasTalons'
          | 'leftLegHasTalons'
          | 'rightLegHasTalons'
          | 'targetingComputerEquipment'
          | 'partialWingJumpBonus'
          | 'ppcCapacitors'
        >
      >;
      /** The critical slots that work again. */
      readonly slots: readonly {
        readonly location: string;
        readonly slotIndex: number;
      }[];
      /**
       * The piloting roll that the hit asked for and nobody made yet, by its
       * place in `pendingPSRs`. It is not made any more.
       */
      readonly droppedRoll?: number;
    };

/** `controllerPlayerId` of a unit the computer plays for an absent player. */
export const COMPUTER_CONTROLLER = 'computer';

/**
 * What the game master told the other side about `unitId`: where it is, and
 * how much they know of it from now on.
 */
export interface IUnitRevealedPayload {
  readonly unitId: string;
  readonly detail: FogDetail;
  /** In a battle of more than two sides: the one that was told. */
  readonly toSide?: GameSide;
  /**
   * The side found it out itself. Only in the log of that side, never in a
   * record: `lib/battle-session/fogView/finds.ts`.
   */
  readonly bySight?: true;
}

/**
 * A public note, once per player regardless of seat count. Only the name
 * already shown in the room belongs in the recording.
 */
export interface IPlayerDeviceChangedPayload {
  readonly displayName: string;
}

/**
 * Names the player who commands a unit of a shared battle from this event
 * on. `ownerPlayerId` is the player it belongs to and never changes, so
 * campaign results stay with the owner's unit and pilot.
 */
export interface IUnitControlChangedPayload {
  readonly unitId: string;
  readonly ownerPlayerId: string;
  readonly controllerPlayerId: string;
  /**
   * `owner-disconnected`: the owner is away and a teammate stands in.
   * `controller-disconnected`: the teammate standing in is away as well.
   * `owner-returned`: the owner is back and commands the unit again.
   * `given-to-computer`: the computer stands in. In battles from before
   * 26 December 2026 it kept the seat for good, which the seat then says.
   */
  readonly reason:
    | 'owner-disconnected'
    | 'controller-disconnected'
    | 'owner-returned'
    | 'given-to-computer';
  /**
   * Only with hidden information: whether the other sides are told of this
   * change, which then names no unit. True for one unit of each player whose
   * units change hands together.
   */
  readonly toAll?: boolean;
}

/**
 * Event-sourced terrain mutation. Carries the resolved terrain string rather
 * than asking replay/hydration consumers to recompute rules from prior combat
 * context.
 */
export interface ITerrainChangedPayload {
  readonly hex: IHexCoordinate;
  readonly terrain: string;
  readonly elevation?: number;
  readonly previousTerrain?: string;
  readonly previousElevation?: number;
  readonly reason:
    | 'battlefield_wreckage'
    | 'damageable_cover_hit'
    | 'weapons_fire'
    | 'ice_broken'
    | 'fire'
    | 'smoke'
    | 'melted';
  readonly sourceEventId?: string;
  readonly sourceUnitId?: string;
  readonly optionalRule?: string;
  /** Where the wind blows, rolled for the battle's first fire. */
  readonly windDirection?: Facing;
}

export interface IMinefieldChangedPayload {
  readonly operation:
    | 'add'
    | 'set'
    | 'remove'
    | 'clear'
    | 'reset'
    | 'detonate'
    | 'detect'
    | 'reveal';
  readonly hex?: IHexCoordinate;
  readonly minefield?: IRepresentedMinefieldState;
  readonly minefields?: Readonly<Record<string, IRepresentedMinefieldState>>;
  readonly detectingSide?: GameSide;
  readonly reason?:
    | 'scenario_setup'
    | 'laid'
    | 'movement_detonation'
    | 'detection'
    | 'clearing'
    | 'mine_sweeper'
    | 'collateral_reset'
    | 'manual_adjustment'
    | 'test_fixture';
  readonly sourceEventId?: string;
  readonly sourceUnitId?: string;
  /** With `reveal`: inferno heat left on `sourceUnitId`. */
  readonly externalHeat?: number;
}

export interface IEmpMinefieldEffectAppliedPayload {
  readonly unitId: string;
  readonly hex: IHexCoordinate;
  readonly roll: number;
  readonly modifier: number;
  readonly modifiedRoll: number;
  readonly effect: 'none' | 'interference' | 'shutdown';
  readonly durationTurns?: number;
  readonly source: 'minefield';
}

/**
 * What a taser or a ProtoMech's Electric Discharge armor did to a unit; for
 * the taser of a squad also what came back on the squad itself.
 */
export interface IUnitShockedPayload {
  readonly unitId: string;
  readonly sourceUnitId: string;
  readonly source: 'mech-taser' | 'battle-armor-taser' | 'discharge-armor';
  /** 2D6, before `modifier`. */
  readonly roll: number;
  readonly modifier?: number;
  readonly effect:
    | 'none'
    | 'interference'
    | 'shutdown'
    | 'trooper-lost'
    | 'feedback';
  /** Turns it lasts, this one included. */
  readonly turns?: number;
  /** What interference adds to the unit's shots and piloting rolls. */
  readonly penalty?: number;
  /** Interference also heats the unit. */
  readonly heat?: true;
  /** The trooper lost. */
  readonly location?: string;
}

/** An order to charge the capacitor of `weaponId`, or to switch a vibroblade or the Blue Shield. */
export interface IEquipmentSwitchedPayload {
  readonly unitId: string;
  readonly on: boolean;
  readonly weaponId?: string;
  /** The units a searchlight light-up lit, for this phase. */
  readonly litUnitIds?: readonly string[];
}

/** A vibroblade is ordered by its arm, in the order's `weaponId`. */
const VIBROBLADE_ORDER_PREFIX = 'vibroblade:';

/**
 * How a shield is held: out of the way, up to stop fire, or ready at the side
 * (MiscType.java:4169-4235, MegaMek 48fcb2f64a1b).
 */
export type ShieldMode = 'none' | 'active' | 'passive';

/** The order id that puts an arm's shield in a mode. */
export function shieldOrderId(
  arm: 'left_arm' | 'right_arm',
  mode: ShieldMode,
): string {
  return `shield:${arm}:${mode}`;
}

/** The arm and mode an order id asks for, if it is a shield order. */
export function shieldOrder(
  orderId: string | undefined,
):
  | { readonly arm: 'left_arm' | 'right_arm'; readonly mode: ShieldMode }
  | undefined {
  const match = /^shield:(left_arm|right_arm):(none|active|passive)$/.exec(
    orderId ?? '',
  );
  return match
    ? {
        arm: match[1] as 'left_arm' | 'right_arm',
        mode: match[2] as ShieldMode,
      }
    : undefined;
}

export function vibrobladeOrderId(location: string): string {
  return `${VIBROBLADE_ORDER_PREFIX}${location}`;
}

/** The arm an order's `weaponId` names, if it orders a vibroblade. */
export function vibrobladeOrderArm(
  weaponId: string | undefined,
): string | undefined {
  return weaponId?.startsWith(VIBROBLADE_ORDER_PREFIX)
    ? weaponId.slice(VIBROBLADE_ORDER_PREFIX.length)
    : undefined;
}

/** A dump names its bin in the order's `weaponId`. */
const DUMP_ORDER_PREFIX = 'dump-ammo:';

export function ammoDumpOrderId(binId: string): string {
  return `${DUMP_ORDER_PREFIX}${binId}`;
}

/** The bin an order's `weaponId` names, if it orders a dump. */
export function ammoDumpOrderBin(
  weaponId: string | undefined,
): string | undefined {
  return weaponId?.startsWith(DUMP_ORDER_PREFIX)
    ? weaponId.slice(DUMP_ORDER_PREFIX.length)
    : undefined;
}

/** The order's `weaponId` that switches a Radical Heat Sink System. */
export const RADICAL_HEAT_SINKS_ORDER_ID = 'radical-heat-sinks';

/** The order's `weaponId` that has a command console's crew swap seats. */
export const CREW_SWAP_ORDER_ID = 'crew-swap';

/** A turn of an active Blue Shield, with the roll it made from the sixth on. */
export interface IBlueShieldCheckedPayload {
  readonly unitId: string;
  readonly turnsUsed: number;
  readonly targetNumber?: number;
  readonly roll?: number;
  readonly burnedOut: boolean;
}

/** The 2d6 a hit made against a searchlight (TWDamageManager.java:912-945). */
export interface ISearchlightCheckedPayload {
  readonly unitId: string;
  /** Where the hit landed. */
  readonly location: string;
  readonly roll: number;
  readonly destroyed: boolean;
}

/** One ghost target made, or not (GhostTargetHelper.java:205-330). */
export interface IGhostTargetRolledPayload {
  readonly unitId: string;
  /** What made it: `ecm`, `console` or `comms`. */
  readonly gear: string;
  readonly targetId: string;
  /** It protects a friend; otherwise it jams an enemy. */
  readonly protects: boolean;
  /** Absent when nothing was rolled. */
  readonly targetNumber?: number;
  readonly roll?: number;
  /**
   * `immune`: a probe sees through it. `capped`: the target has three.
   * `suppressed`: enemy ECM covers the maker. `lapsed`: no target any more.
   */
  readonly result:
    | 'success'
    | 'failed'
    | 'immune'
    | 'capped'
    | 'suppressed'
    | 'lapsed';
  /** Its own stealth armor turned the Angel suite's success on it as well. */
  readonly jamsItself?: true;
}

/** The failure roll of a turn with the Radical Heat Sink System on. */
export interface IRadicalHeatSinksCheckedPayload {
  readonly unitId: string;
  /** Turns of use in a row, this one included. */
  readonly uses: number;
  readonly targetNumber: number;
  readonly roll: number;
  readonly failed: boolean;
}

/** A Flawed Cooling System roll at a phase's end. */
export interface ICoolingFlawCheckedPayload {
  readonly unitId: string;
  readonly reason: 'damage' | 'fall' | 'struck';
  readonly roll: number;
  readonly active: boolean;
}

/** An aircraft came down at altitude 0. Its damage follows as events. */
export interface IAircraftCrashedPayload {
  readonly unitId: string;
  /** Where it comes to rest. */
  readonly position: IHexCoordinate;
  /** The last try to land it. Absent when nobody could try. */
  readonly landing?: {
    readonly targetNumber: number;
    readonly roll: number;
    readonly passed: boolean;
  };
  readonly damage: number;
  /** Units pushed out of the hex it came down in. */
  readonly displacements?: readonly IPhysicalDisplacement[];
  /** It is lost whatever the damage: in water or off the map. */
  readonly lost?: 'water' | 'off-map';
  /** Rough ground or rubble broke its landing gear. */
  readonly gearHit?: true;
}

/**
 * Union type for all event payloads.
 */
export type GameEventPayload =
  | IGameCreatedPayload
  | IGameStartedPayload
  | IGameEndedPayload
  | ITurnStartedPayload
  | ITurnEndedPayload
  | IPhaseChangedPayload
  | IInitiativeRolledPayload
  | IInitiativeOrderSetPayload
  | IMovementDeclaredPayload
  | IMovementInterruptedPayload
  | IMovementInvalidPayload
  | IMovementLockedPayload
  | IRuntimeMovementStateChangedPayload
  | IFacingChangedPayload
  | IStealthArmorSwitchedPayload
  | IEquipmentSwitchedPayload
  | IBlueShieldCheckedPayload
  | ISearchlightCheckedPayload
  | IGhostTargetRolledPayload
  | IRadicalHeatSinksCheckedPayload
  | ICoolingFlawCheckedPayload
  | IAircraftCrashedPayload
  | IUnitOrderGivenPayload
  | IC3NetworkChosenPayload
  | IAttackDeclaredPayload
  | IAttackLockedPayload
  | IAttacksRevealedPayload
  | IAttackResolvedPayload
  | IRedactedAttackResolvedPayload
  | IDamageAppliedPayload
  | IHeatPayload
  | IPilotHitPayload
  | IPilotWakeUpRolledPayload
  | IConsciousnessRolledPayload
  | ICommandResultPublishedPayload
  | IAmmoExplosionPayload
  | IUnitDestroyedPayload
  | IRedactedUnitDestroyedPayload
  | ITerrainChangedPayload
  | IMinefieldChangedPayload
  | IEmpMinefieldEffectAppliedPayload
  | IUnitShockedPayload
  | ICriticalHitResolvedPayload
  | IPSRTriggeredPayload
  | IPSRResolvedPayload
  | IUnitFellPayload
  | IUnitStuckPayload
  | IUnitStoodPayload
  | IPhysicalAttackDeclaredPayload
  | IPhysicalAttackResolvedPayload
  | IGroundObjectPickedUpPayload
  | IGroundObjectDroppedPayload
  | IShutdownCheckPayload
  | IHeatEffectAppliedPayload
  | IStartupAttemptPayload
  | IAmmoConsumedPayload
  | IAMSInterceptionPayload
  | IRedactedAMSInterceptionPayload
  | IDesignatorMarkerAppliedPayload
  | IWeaponJamChangedPayload
  | ISpottingDeclaredPayload
  | IHexAttackDeclaredPayload
  | IHexAttackResolvedPayload
  | IArtilleryFiredPayload
  | IAttackInvalidPayload
  | ILocationDestroyedPayload
  | ILocationBreachedPayload
  | ITransferDamagePayload
  | IComponentDestroyedPayload
  | ICriticalHitPayload
  | IRetreatTriggeredPayload
  | IUnitRetreatedPayload
  | IArrivalHexChosenPayload
  | IUnitArrivedPayload
  | IUnitBoardedPayload
  | IUnitGotOffPayload
  | IUnitWentBelowPayload
  | ITunnelExitChosenPayload
  | IUnitCameUpPayload
  | IUnitEjectedPayload
  | INeuralInterfaceStateChangedPayload
  | IMotiveDamagedPayload
  | IMotivePenaltyAppliedPayload
  | IVehicleImmobilizedPayload
  | ITurretLockedPayload
  | IVehicleCrewStunnedPayload
  | IVTOLCrashCheckPayload
  | ITrooperKilledPayload
  | ISquadEliminatedPayload
  | ISwarmAttachedPayload
  | ISwarmDamagePayload
  | ISwarmDismountedPayload
  | ILegAttackPayload
  | ILegAttackResolvedPayload
  | IVibroClawAttackResolvedPayload
  | IMimeticBonusPayload
  | IStealthBonusPayload
  | IObjectiveCapturedPayload
  | IObjectiveLostPayload
  | IObjectiveProgressPayload
  | IVictoryPointsScoredPayload
  | IVictoryProposalChangedPayload
  | IMoraleShiftedPayload
  | IWithdrawalDeclaredPayload
  | IForcedWithdrawalTriggeredPayload
  | IPlayerDeviceChangedPayload
  | IUnitControlChangedPayload
  | IUnitRevealedPayload
  | IGmCorrectionAppliedPayload
  // Indirect-fire dispatch events.
  | IIndirectFireSpotterSelectedPayload
  | IIndirectFireSpotterLostPayload
  | IIndirectFireForwardObserverPayload
  | IIndirectFireNarcOverridePayload;

/**
 * Complete game event with payload.
 */
export interface IGameEvent extends IGameEventBase {
  /** Event-specific payload */
  readonly payload: GameEventPayload;
}
