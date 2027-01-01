import {
  GameEventType,
  type IAMSInterceptionPayload,
  type IAmmoConsumedPayload,
  type IArtilleryFiredPayload,
  type IHexAttackDeclaredPayload,
  type IHexAttackResolvedPayload,
  type IAttackDeclaredPayload,
  type IAttackResolvedPayload,
  type IAttacksRevealedPayload,
  type ICriticalHitResolvedPayload,
  type ILocationBreachedPayload,
  type IDamageAppliedPayload,
  type IDesignatorMarkerAppliedPayload,
  type IEmpMinefieldEffectAppliedPayload,
  type IUnitShockedPayload,
  type IFacingChangedPayload,
  type IGameCreatedPayload,
  type IGameEndedPayload,
  type IGameEvent,
  type IGameStartedPayload,
  type IGameState,
  type IGroundObjectDroppedPayload,
  type IGroundObjectPickedUpPayload,
  type IHeatPayload,
  type IInitiativeOrderSetPayload,
  type IInitiativeRolledPayload,
  type ILocationDestroyedPayload,
  type IMinefieldChangedPayload,
  type IMoraleShiftedPayload,
  type IMotiveDamagedPayload,
  type IVTOLCrashCheckPayload,
  type IMovementDeclaredPayload,
  type IMovementInterruptedPayload,
  type IMovementEnhancementActivatedPayload,
  type INeuralInterfaceStateChangedPayload,
  type IObjectiveCapturedPayload,
  type IObjectiveLostPayload,
  type IObjectiveProgressPayload,
  type IVictoryPointsScoredPayload,
  type IVictoryProposalChangedPayload,
  type IPhaseChangedPayload,
  type IPhysicalAttackDeclaredPayload,
  type IPhysicalAttackResolvedPayload,
  type IPilotHitPayload,
  type IPilotWakeUpRolledPayload,
  type IConsciousnessRolledPayload,
  type IPSRResolvedPayload,
  type IPSRTriggeredPayload,
  type IRetreatTriggeredPayload,
  type IRuntimeMovementStateChangedPayload,
  type IShutdownCheckPayload,
  type ISpottingDeclaredPayload,
  type IStartupAttemptPayload,
  type ISwarmAttachedPayload,
  type ISwarmDismountedPayload,
  type ITerrainChangedPayload,
  type IUnitDestroyedPayload,
  type IUnitEjectedPayload,
  type IUnitFellPayload,
  type IArrivalHexChosenPayload,
  type IUnitArrivedPayload,
  type IUnitBoardedPayload,
  type IUnitGotOffPayload,
  type IUnitCameUpPayload,
  type IUnitWentBelowPayload,
  type ITunnelExitChosenPayload,
  type IUnitRetreatedPayload,
  type IUnitStoodPayload,
  type IUnitStuckPayload,
  type IStealthArmorSwitchedPayload,
  type IUnitOrderGivenPayload,
  type IC3NetworkChosenPayload,
  type IWeaponJamChangedPayload,
  type IWithdrawalDeclaredPayload,
} from '@/types/gameplay';

import {
  applySwarmAttached,
  applySwarmDismounted,
  followSwarmHosts,
} from '../battlearmor/swarmState';
import { applyC3NetworkChosen } from '../c3Network/order';
import { withImpHits } from '../damage/improvedMagneticPulse';
import { withTargetHeat } from '../damage/targetHeat';
import { applyCoolingFlawChecked } from '../flawedCooling';
import { applyGhostTargetRolled } from '../ghostTargetState';
import { applySearchlightChecked } from '../searchlights';
import { applyUnitShocked } from '../tasers';
import {
  applyAttackDeclared,
  applyAttackLocked,
  applyAttacksRevealed,
  applyFacingChanged,
  applyEndOfMove,
  applyMovementDeclared,
  applyMovementEnhancementActivated,
  applyMovementLocked,
  applyRuntimeMovementStateChanged,
} from './actionLocking';
import { applyAircraftCrashed } from './aircraftCrash';
import {
  applyTunnelExitChosen,
  applyUnitCameUp,
  applyUnitWentBelow,
} from './belowState';
import {
  applyCriticalHitResolved,
  applyDamageApplied,
  applyHeatChange,
  applyConsciousnessRolled,
  applyPilotHit,
  applyPilotWakeUpRolled,
  applyUnitDestroyed,
} from './damageResolution';
import {
  applyAMSInterception,
  applyAmmoConsumed,
  applyDesignatorMarkerApplied,
  applyEmpMinefieldEffectApplied,
  applyMoraleShifted,
  applyNeuralInterfaceStateChanged,
  applyPhysicalAttackDeclared,
  applyPhysicalAttackResolved,
  applyPSRResolved,
  applyPSRTriggered,
  applyRetreatTriggered,
  applyShutdownCheck,
  applySpottingDeclared,
  applyStartupAttempt,
  applyUnitEjected,
  applyUnitFell,
  applyUnitRetreated,
  applyUnitStood,
  applyUnitStuck,
  applyWithdrawalDeclared,
} from './extendedCombat';
import { applyGmCorrectionApplied } from './gmCorrectionState';
import {
  applyGroundObjectDropped,
  applyGroundObjectPickedUp,
} from './groundObjects';
import {
  applyHexAttackDeclared,
  applyHexAttackResolved,
  applyShotsFired,
} from './hexAttackState';
import { applyLimbLeftInHex } from './improvisedClubs';
import {
  applyGameCreated,
  applyGameEnded,
  applyGameStarted,
} from './lifecycle';
import { applyLocationBreached } from './locationBreached';
import { applyMovementInterrupted } from './movementInterrupted';
import {
  applyObjectiveCaptured,
  applyObjectiveLost,
  applyObjectiveProgress,
  applyVictoryPointsScored,
  applyVictoryProposalChanged,
} from './objectiveReducer';
import {
  applyUnitBoarded,
  applyUnitGotOff,
  reduceWithPassengers,
} from './passengerState';
import {
  applyInitiativeOrderSet,
  applyInitiativeRolled,
  applyPhaseChanged,
  applyStampedPhase,
  applyTurnStarted,
} from './phaseManagement';
import { applyRadicalHeatSinksChecked } from './radicalHeatSinks';
import { applyArrivalHexChosen, applyUnitArrived } from './reinforcementState';
import { applyStealthArmorSwitched } from './stealthArmorState';
import {
  applyBlueShieldChecked,
  applyEquipmentSwitched,
  spendPpcCharge,
} from './switchedEquipmentState';
import { applyMinefieldChanged, applyTerrainChanged } from './terrainReducer';
import { applyUnitControlChanged } from './unitControlState';
import { applyUnitOrderGiven, applyWeaponJamChanged } from './unitOrderState';
import { updateUnitState } from './unitStatePatch';
import {
  applyVehicleMotiveDamaged,
  applyVTOLCrashCheck,
} from './vehicleCombatStateUpdates';

type EventHandler = (state: IGameState, event: IGameEvent) => IGameState;
type PayloadHandler<TPayload> = (
  state: IGameState,
  payload: TPayload,
) => IGameState;

function withPayload<TPayload>(
  handler: PayloadHandler<TPayload>,
): EventHandler {
  return (state, event) => handler(state, event.payload as TPayload);
}

function applyAttackResolvedEdgeSpend(
  state: IGameState,
  payload: IAttackResolvedPayload,
): IGameState {
  const { edgePointsRemaining, targetId } = payload;
  if (edgePointsRemaining === undefined) return state;

  return updateUnitState(state, targetId, (target) => ({
    ...target,
    edgePointsRemaining,
  }));
}

function applyAttackResolved(
  state: IGameState,
  payload: IAttackResolvedPayload,
): IGameState {
  const resolved = withTargetHeat(
    spendPpcCharge(
      applyAttackResolvedEdgeSpend(applyShotsFired(state, payload), payload),
      payload.attackerId,
      payload.weaponId,
    ),
    payload.targetId,
    payload.targetHeat,
  );
  return withImpHits(
    resolved,
    payload.targetId,
    state.units[payload.attackerId]?.ammoState?.[payload.ammoBinId ?? ''],
    payload.hit ? (payload.damage ?? 0) : 0,
  );
}

const noStateChange: EventHandler = (state) => state;

const EVENT_HANDLERS: Partial<Record<GameEventType, EventHandler>> = {
  [GameEventType.GameCreated]:
    withPayload<IGameCreatedPayload>(applyGameCreated),
  [GameEventType.GameStarted]:
    withPayload<IGameStartedPayload>(applyGameStarted),
  [GameEventType.GameEnded]: withPayload<IGameEndedPayload>(applyGameEnded),
  [GameEventType.PhaseChanged]: (state, event) =>
    applyPhaseChanged(state, event, event.payload as IPhaseChangedPayload),
  [GameEventType.TurnStarted]: applyTurnStarted,
  [GameEventType.InitiativeRolled]: withPayload<IInitiativeRolledPayload>(
    applyInitiativeRolled,
  ),
  [GameEventType.InitiativeOrderSet]: withPayload<IInitiativeOrderSetPayload>(
    applyInitiativeOrderSet,
  ),
  [GameEventType.MovementDeclared]: (state, event) => {
    const payload = event.payload as IMovementDeclaredPayload;
    const moved = applyMovementDeclared(state, payload);
    // An old hosted match shows an enemy's move after the phase that ended it.
    return event.phase === state.phase
      ? moved
      : applyEndOfMove(moved, payload.unitId);
  },
  [GameEventType.MovementLocked]: applyMovementLocked,
  [GameEventType.MovementInterrupted]: withPayload<IMovementInterruptedPayload>(
    applyMovementInterrupted,
  ),
  [GameEventType.RuntimeMovementStateChanged]:
    withPayload<IRuntimeMovementStateChangedPayload>(
      applyRuntimeMovementStateChanged,
    ),
  [GameEventType.MovementEnhancementActivated]:
    withPayload<IMovementEnhancementActivatedPayload>(
      applyMovementEnhancementActivated,
    ),
  [GameEventType.EquipmentSwitched]: withPayload(applyEquipmentSwitched),
  [GameEventType.BlueShieldChecked]: withPayload(applyBlueShieldChecked),
  [GameEventType.SearchlightChecked]: withPayload(applySearchlightChecked),
  [GameEventType.GhostTargetRolled]: withPayload(applyGhostTargetRolled),
  [GameEventType.CoolingFlawChecked]: withPayload(applyCoolingFlawChecked),
  [GameEventType.AircraftCrashed]: withPayload(applyAircraftCrashed),
  [GameEventType.RadicalHeatSinksChecked]: withPayload(
    applyRadicalHeatSinksChecked,
  ),
  [GameEventType.StealthArmorSwitched]:
    withPayload<IStealthArmorSwitchedPayload>(applyStealthArmorSwitched),
  [GameEventType.C3NetworkChosen]:
    withPayload<IC3NetworkChosenPayload>(applyC3NetworkChosen),
  [GameEventType.UnitOrderGiven]:
    withPayload<IUnitOrderGivenPayload>(applyUnitOrderGiven),
  [GameEventType.FacingChanged]:
    withPayload<IFacingChangedPayload>(applyFacingChanged),
  [GameEventType.AttackDeclared]:
    withPayload<IAttackDeclaredPayload>(applyAttackDeclared),
  [GameEventType.AttackLocked]: applyAttackLocked,
  [GameEventType.AttacksRevealed]:
    withPayload<IAttacksRevealedPayload>(applyAttacksRevealed),
  [GameEventType.DamageApplied]:
    withPayload<IDamageAppliedPayload>(applyDamageApplied),
  [GameEventType.MotiveDamaged]: withPayload<IMotiveDamagedPayload>(
    applyVehicleMotiveDamaged,
  ),
  [GameEventType.VTOLCrashCheck]:
    withPayload<IVTOLCrashCheckPayload>(applyVTOLCrashCheck),
  // Kept for the turn: what melee the unit has left reads it (physicalTiming).
  [GameEventType.HexAttackDeclared]: (state, event) =>
    applyHexAttackDeclared(
      { ...state, turnEvents: [...state.turnEvents, event] },
      event.payload as IHexAttackDeclaredPayload,
    ),
  [GameEventType.HexAttackResolved]: withPayload<IHexAttackResolvedPayload>(
    applyHexAttackResolved,
  ),
  [GameEventType.ArtilleryFired]: withPayload<IArtilleryFiredPayload>(
    (state, { attackerId, weaponId }) =>
      applyShotsFired(state, { attackerId, weaponId, shotsFired: 1 }),
  ),
  [GameEventType.HeatGenerated]: withPayload<IHeatPayload>(applyHeatChange),
  [GameEventType.HeatDissipated]: withPayload<IHeatPayload>(applyHeatChange),
  [GameEventType.PilotHit]: withPayload<IPilotHitPayload>(applyPilotHit),
  [GameEventType.ConsciousnessRolled]: withPayload<IConsciousnessRolledPayload>(
    applyConsciousnessRolled,
  ),
  [GameEventType.PilotWakeUpRolled]: withPayload<IPilotWakeUpRolledPayload>(
    applyPilotWakeUpRolled,
  ),
  [GameEventType.UnitDestroyed]:
    withPayload<IUnitDestroyedPayload>(applyUnitDestroyed),
  [GameEventType.CriticalHitResolved]: withPayload<ICriticalHitResolvedPayload>(
    applyCriticalHitResolved,
  ),
  [GameEventType.PSRTriggered]:
    withPayload<IPSRTriggeredPayload>(applyPSRTriggered),
  [GameEventType.PSRResolved]:
    withPayload<IPSRResolvedPayload>(applyPSRResolved),
  [GameEventType.UnitFell]: withPayload<IUnitFellPayload>(applyUnitFell),
  [GameEventType.UnitStuck]: withPayload<IUnitStuckPayload>(applyUnitStuck),
  [GameEventType.UnitStood]: withPayload<IUnitStoodPayload>(applyUnitStood),
  [GameEventType.PhysicalAttackDeclared]:
    withPayload<IPhysicalAttackDeclaredPayload>(applyPhysicalAttackDeclared),
  [GameEventType.PhysicalAttackLocked]: applyAttackLocked,
  [GameEventType.LocationDestroyed]:
    withPayload<ILocationDestroyedPayload>(applyLimbLeftInHex),
  [GameEventType.PhysicalAttackResolved]:
    withPayload<IPhysicalAttackResolvedPayload>(applyPhysicalAttackResolved),
  [GameEventType.GroundObjectPickedUp]:
    withPayload<IGroundObjectPickedUpPayload>(applyGroundObjectPickedUp),
  [GameEventType.GroundObjectDropped]: withPayload<IGroundObjectDroppedPayload>(
    applyGroundObjectDropped,
  ),
  [GameEventType.ShutdownCheck]:
    withPayload<IShutdownCheckPayload>(applyShutdownCheck),
  [GameEventType.StartupAttempt]:
    withPayload<IStartupAttemptPayload>(applyStartupAttempt),
  [GameEventType.AmmoConsumed]:
    withPayload<IAmmoConsumedPayload>(applyAmmoConsumed),
  [GameEventType.AMSInterception]:
    withPayload<IAMSInterceptionPayload>(applyAMSInterception),
  [GameEventType.DesignatorMarkerApplied]:
    withPayload<IDesignatorMarkerAppliedPayload>(applyDesignatorMarkerApplied),
  [GameEventType.WeaponJamChanged]: withPayload<IWeaponJamChangedPayload>(
    applyWeaponJamChanged,
  ),
  [GameEventType.SpottingDeclared]: withPayload<ISpottingDeclaredPayload>(
    applySpottingDeclared,
  ),
  [GameEventType.RetreatTriggered]: withPayload<IRetreatTriggeredPayload>(
    applyRetreatTriggered,
  ),
  [GameEventType.ArrivalHexChosen]: withPayload<IArrivalHexChosenPayload>(
    applyArrivalHexChosen,
  ),
  [GameEventType.UnitArrived]:
    withPayload<IUnitArrivedPayload>(applyUnitArrived),
  [GameEventType.UnitBoarded]:
    withPayload<IUnitBoardedPayload>(applyUnitBoarded),
  [GameEventType.UnitGotOff]: withPayload<IUnitGotOffPayload>(applyUnitGotOff),
  [GameEventType.UnitWentBelow]:
    withPayload<IUnitWentBelowPayload>(applyUnitWentBelow),
  [GameEventType.TunnelExitChosen]: withPayload<ITunnelExitChosenPayload>(
    applyTunnelExitChosen,
  ),
  [GameEventType.UnitCameUp]: withPayload<IUnitCameUpPayload>(applyUnitCameUp),
  [GameEventType.UnitRetreated]:
    withPayload<IUnitRetreatedPayload>(applyUnitRetreated),
  [GameEventType.UnitEjected]:
    withPayload<IUnitEjectedPayload>(applyUnitEjected),
  [GameEventType.NeuralInterfaceStateChanged]:
    withPayload<INeuralInterfaceStateChangedPayload>(
      applyNeuralInterfaceStateChanged,
    ),
  [GameEventType.MoraleShifted]:
    withPayload<IMoraleShiftedPayload>(applyMoraleShifted),
  [GameEventType.WithdrawalDeclared]: withPayload<IWithdrawalDeclaredPayload>(
    applyWithdrawalDeclared,
  ),
  [GameEventType.ObjectiveCaptured]: withPayload<IObjectiveCapturedPayload>(
    applyObjectiveCaptured,
  ),
  [GameEventType.ObjectiveLost]:
    withPayload<IObjectiveLostPayload>(applyObjectiveLost),
  [GameEventType.ObjectiveProgress]: withPayload<IObjectiveProgressPayload>(
    applyObjectiveProgress,
  ),
  [GameEventType.LocationBreached]: withPayload<ILocationBreachedPayload>(
    applyLocationBreached,
  ),
  [GameEventType.VictoryPointsScored]: withPayload<IVictoryPointsScoredPayload>(
    applyVictoryPointsScored,
  ),
  [GameEventType.VictoryProposalChanged]:
    withPayload<IVictoryProposalChangedPayload>(applyVictoryProposalChanged),
  [GameEventType.TerrainChanged]:
    withPayload<ITerrainChangedPayload>(applyTerrainChanged),
  [GameEventType.MinefieldChanged]: withPayload<IMinefieldChangedPayload>(
    applyMinefieldChanged,
  ),
  [GameEventType.EmpMinefieldEffectApplied]:
    withPayload<IEmpMinefieldEffectAppliedPayload>(
      applyEmpMinefieldEffectApplied,
    ),
  [GameEventType.UnitShocked]: withPayload<IUnitShockedPayload>(
    (state, payload) =>
      updateUnitState(state, payload.unitId, (unit) =>
        applyUnitShocked(unit, payload),
      ),
  ),
  [GameEventType.SwarmAttached]:
    withPayload<ISwarmAttachedPayload>(applySwarmAttached),
  [GameEventType.SwarmDismounted]:
    withPayload<ISwarmDismountedPayload>(applySwarmDismounted),
  [GameEventType.AttackResolved]:
    withPayload<IAttackResolvedPayload>(applyAttackResolved),
  [GameEventType.TurnEnded]: noStateChange,
  [GameEventType.HeatEffectApplied]: noStateChange,
  [GameEventType.CriticalHit]: noStateChange,
  [GameEventType.AmmoExplosion]: noStateChange,
  [GameEventType.ForcedWithdrawalTriggered]: noStateChange,
  [GameEventType.PlayerDeviceChanged]: noStateChange,
  [GameEventType.UnitControlChanged]: applyUnitControlChanged,
  [GameEventType.UnitRevealed]: noStateChange,
  [GameEventType.GmCorrectionApplied]: applyGmCorrectionApplied,
};

export function applyEvent(state: IGameState, event: IGameEvent): IGameState {
  // These read or change who is aboard or in a tunnel themselves.
  return event.type === GameEventType.UnitBoarded ||
    event.type === GameEventType.UnitGotOff ||
    event.type === GameEventType.UnitWentBelow ||
    event.type === GameEventType.TunnelExitChosen ||
    event.type === GameEventType.UnitCameUp
    ? reduceEvent(state, event)
    : reduceWithPassengers(state, (all) => reduceEvent(all, event));
}

function reduceEvent(state: IGameState, event: IGameEvent): IGameState {
  const inPhase = state.directResolution
    ? applyStampedPhase(state, event.phase)
    : state;
  return followSwarmHosts(
    (EVENT_HANDLERS[event.type] ?? noStateChange)(inPhase, event),
  );
}
