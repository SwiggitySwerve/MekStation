/**
 * Rows for what happens to one unit. Where the kind of event alone would
 * give away what is inside the unit, an enemy is told only from that step.
 */
import type {
  IAircraftCrashedPayload,
  IAmmoConsumedPayload,
  IAmmoExplosionPayload,
  IBlueShieldCheckedPayload,
  IComponentDestroyedPayload,
  ICoolingFlawCheckedPayload,
  ICriticalHitPayload,
  ICriticalHitResolvedPayload,
  IHeatEffectAppliedPayload,
  IHeatPayload,
  ILocationBreachedPayload,
  ILocationDestroyedPayload,
  IMotiveDamagedPayload,
  IMotivePenaltyAppliedPayload,
  INeuralInterfaceStateChangedPayload,
  IPilotHitPayload,
  IPilotWakeUpRolledPayload,
  IConsciousnessRolledPayload,
  IPSRResolvedPayload,
  IPSRTriggeredPayload,
  IRadicalHeatSinksCheckedPayload,
  ISearchlightCheckedPayload,
  IGhostTargetRolledPayload,
  IShutdownCheckPayload,
  ISquadEliminatedPayload,
  IStartupAttemptPayload,
  ITransferDamagePayload,
  ITrooperKilledPayload,
  ITurretLockedPayload,
  IArrivalHexChosenPayload,
  IUnitArrivedPayload,
  IUnitBoardedPayload,
  IUnitGotOffPayload,
  ITunnelExitChosenPayload,
  IUnitCameUpPayload,
  IUnitWentBelowPayload,
  IUnitDestroyedPayload,
  IUnitEjectedPayload,
  IUnitFellPayload,
  IUnitStoodPayload,
  IUnitStuckPayload,
  IVehicleCrewStunnedPayload,
  IVehicleImmobilizedPayload,
  IVTOLCrashCheckPayload,
  IWeaponJamChangedPayload,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { PSRTrigger } from '@/types/gameplay/PSRTriggerCodes';

import { displacements } from './shownEvents.movement';
import {
  COMMAND_DICE,
  orderRule,
  subjectRule,
  partyRule,
  unitRule,
  type Field,
} from './shownEvents.rule';

const CODES: readonly string[] = Object.values(PSRTrigger);
const CODE_WORDS = /^([a-z]+(_[a-z]+)*|[a-z]+(-[a-z]+)*_miss)$/;

/** A trigger source is a rule code or the id of the unit that caused it. */
const triggerSource: Field = (value, cut) =>
  typeof value === 'string' &&
  cut.reads('unit', 'exact') &&
  (CODES.includes(value) || CODE_WORDS.test(value) || cut.knows(value))
    ? value
    : undefined;

const heat = unitRule(
  {
    unitId: 'contact',
    amount: 'exact',
    source: 'exact',
    newTotal: 'exact',
    previousTotal: 'exact',
    previousThreshold: 'exact',
    currentThreshold: 'exact',
    ammoExplosionRisk: 'exact',
    breakdown: 'exact',
  } satisfies Record<keyof IHeatPayload, Field>,
  'exact',
);

export const UNIT_RULES = {
  [GameEventType.AircraftCrashed]: unitRule({
    unitId: 'contact',
    position: 'contact',
    landing: 'exact',
    damage: 'exact',
    displacements,
    lost: 'contact',
    gearHit: 'exact',
  } satisfies Record<keyof IAircraftCrashedPayload, Field>),
  [GameEventType.UnitDestroyed]: subjectRule(
    { unit: 'unitId', killer: 'killerUnitId' },
    'contact',
    {
      unitId: 'contact',
      cause: 'identified',
      killerUnitId: { killer: 'contact' },
    } satisfies Record<keyof IUnitDestroyedPayload, Field>,
  ),
  [GameEventType.ArrivalHexChosen]: orderRule({
    unitId: 'owner',
    hex: 'owner',
    taken: 'owner',
  } satisfies Record<keyof IArrivalHexChosenPayload, Field>),
  [GameEventType.UnitArrived]: unitRule({
    unitId: 'contact',
    position: 'contact',
    facing: 'contact',
    turn: 'contact',
  } satisfies Record<keyof IUnitArrivedPayload, Field>),
  [GameEventType.UnitBoarded]: partyRule(
    { unit: 'unitId', carrier: 'carrierId' },
    {
      unitId: { unit: 'contact' },
      carrierId: { carrier: 'contact' },
      room: { unit: 'exact' },
      space: { unit: 'exact' },
      turn: { unit: 'contact' },
    } satisfies Record<keyof IUnitBoardedPayload, Field>,
  ),
  [GameEventType.UnitGotOff]: partyRule(
    { unit: 'unitId', carrier: 'carrierId' },
    {
      unitId: { unit: 'contact' },
      carrierId: { carrier: 'contact' },
      position: { unit: 'contact' },
      facing: { unit: 'contact' },
      turn: { unit: 'contact' },
      escapeRoll: { unit: 'exact' },
    } satisfies Record<keyof IUnitGotOffPayload, Field>,
  ),
  [GameEventType.UnitWentBelow]: {
    ...unitRule({
      unitId: 'contact',
      tunnelId: 'contact',
      entrance: 'contact',
    } satisfies Record<keyof IUnitWentBelowPayload, Field>),
    leaves: () => true,
  },
  [GameEventType.TunnelExitChosen]: orderRule({
    unitId: 'owner',
    exit: 'owner',
    due: 'owner',
  } satisfies Record<keyof ITunnelExitChosenPayload, Field>),
  [GameEventType.UnitCameUp]: unitRule({
    unitId: 'contact',
    position: 'contact',
    facing: 'contact',
    turn: 'contact',
  } satisfies Record<keyof IUnitCameUpPayload, Field>),
  [GameEventType.UnitEjected]: unitRule({
    unitId: 'contact',
    turn: 'contact',
    reason: 'exact',
    targetNumber: 'exact',
    roll: 'exact',
    edgeTrigger: 'exact',
    edgePointsRemaining: 'exact',
    edgeSupersededRoll: 'exact',
  } satisfies Record<keyof IUnitEjectedPayload, Field>),
  [GameEventType.SearchlightChecked]: unitRule({
    unitId: 'contact',
    location: 'exact',
    roll: 'exact',
    destroyed: 'exact',
  } satisfies Record<keyof ISearchlightCheckedPayload, Field>),
  // The side a ghost target reaches is told of it, and who made it if in sight.
  [GameEventType.GhostTargetRolled]: partyRule(
    { unit: 'unitId', target: 'targetId' },
    {
      unitId: { unit: 'contact' },
      gear: { unit: 'exact' },
      targetId: { target: 'contact' },
      protects: { target: 'contact' },
      targetNumber: { unit: 'exact' },
      roll: { unit: 'exact' },
      result: { target: 'contact' },
      jamsItself: { unit: 'exact' },
    } satisfies Record<keyof IGhostTargetRolledPayload, Field>,
  ),
  [GameEventType.UnitFell]: unitRule({
    unitId: 'contact',
    edgeRerolls: 'exact',
    edgePointsRemaining: 'exact',
    fallDamage: 'exact',
    newFacing: 'contact',
    pilotDamage: 'exact',
    rolls: COMMAND_DICE,
    location: 'identified',
    reason: 'exact',
    reasonCode: 'exact',
  } satisfies Record<keyof IUnitFellPayload, Field>),
  [GameEventType.UnitStuck]: unitRule({
    unitId: 'contact',
    reason: 'exact',
    reasonCode: 'exact',
    canUnstickByJumping: 'exact',
  } satisfies Record<keyof IUnitStuckPayload, Field>),
  [GameEventType.UnitStood]: unitRule({
    unitId: 'contact',
    turn: 'contact',
    roll: 'exact',
    targetNumber: 'exact',
    automaticSuccessReason: 'exact',
    rolls: COMMAND_DICE,
  } satisfies Record<keyof IUnitStoodPayload, Field>),
  [GameEventType.PSRTriggered]: unitRule(
    {
      unitId: 'contact',
      reason: 'exact',
      additionalModifier: 'exact',
      triggerSource,
      basePilotingSkill: 'exact',
      reasonCode: 'exact',
      fallDrop: 'exact',
      terrainLevel: 'exact',
      actuatorLeg: 'exact',
      fixedTargetNumber: 'exact',
      automaticFailure: 'exact',
      noGround: 'exact',
    } satisfies Record<keyof IPSRTriggeredPayload, Field>,
    'exact',
  ),
  [GameEventType.PSRResolved]: unitRule(
    {
      unitId: 'contact',
      targetNumber: 'exact',
      automaticFailure: 'exact',
      roll: 'exact',
      modifiers: 'exact',
      passed: 'exact',
      reason: 'exact',
      edgeReroll: 'exact',
      edgeSuperseded: 'exact',
      edgeTrigger: 'exact',
      edgePointsRemaining: 'exact',
      outOfControl: 'exact',
      altitudeLost: 'exact',
      rolls: COMMAND_DICE,
      reasonCode: 'exact',
    } satisfies Record<keyof IPSRResolvedPayload, Field>,
    'exact',
  ),
  [GameEventType.HeatGenerated]: heat,
  [GameEventType.HeatDissipated]: heat,
  [GameEventType.HeatEffectApplied]: unitRule(
    {
      unitId: 'contact',
      threshold: 'exact',
      effect: 'exact',
      heatLevel: 'exact',
    } satisfies Record<keyof IHeatEffectAppliedPayload, Field>,
    'exact',
  ),
  [GameEventType.ShutdownCheck]: unitRule(
    {
      unitId: 'contact',
      heatLevel: 'exact',
      targetNumber: 'exact',
      roll: 'exact',
      shutdownOccurred: 'exact',
      automatic: 'exact',
      rolls: COMMAND_DICE,
    } satisfies Record<keyof IShutdownCheckPayload, Field>,
    'exact',
  ),
  [GameEventType.StartupAttempt]: unitRule(
    {
      unitId: 'contact',
      targetNumber: 'exact',
      roll: 'exact',
      success: 'exact',
      rolls: COMMAND_DICE,
    } satisfies Record<keyof IStartupAttemptPayload, Field>,
    'exact',
  ),
  [GameEventType.PilotHit]: unitRule(
    {
      unitId: 'contact',
      wounds: 'exact',
      totalWounds: 'exact',
      source: 'exact',
      consciousnessCheckRequired: 'exact',
      consciousnessCheckPassed: 'exact',
      edgeReroll: 'exact',
      edgeSuperseded: 'exact',
      edgeTrigger: 'exact',
      edgePointsRemaining: 'exact',
      rolls: COMMAND_DICE,
      knockedOutRoles: 'exact',
      pilotExtraHits: 'exact',
    } satisfies Record<keyof IPilotHitPayload, Field>,
    'exact',
  ),
  [GameEventType.PilotWakeUpRolled]: unitRule(
    {
      unitId: 'contact',
      targetNumber: 'exact',
      roll: 'exact',
      awake: 'exact',
      crewRole: 'exact',
    } satisfies Record<keyof IPilotWakeUpRolledPayload, Field>,
    'exact',
  ),
  [GameEventType.ConsciousnessRolled]: unitRule(
    {
      unitId: 'contact',
      targetNumber: 'exact',
      roll: 'exact',
      awake: 'exact',
      crewRole: 'exact',
      edgeSupersededRoll: 'exact',
      edgeTrigger: 'exact',
      edgePointsRemaining: 'exact',
    } satisfies Record<keyof IConsciousnessRolledPayload, Field>,
    'exact',
  ),
  [GameEventType.AmmoExplosion]: unitRule({
    unitId: 'contact',
    location: 'identified',
    binId: 'exact',
    equipmentName: 'exact',
    weaponType: 'exact',
    roundsDestroyed: 'exact',
    damage: 'exact',
    caseProtection: 'exact',
    reducedTo: 'exact',
    source: 'exact',
  } satisfies Record<keyof IAmmoExplosionPayload, Field>),
  [GameEventType.AmmoConsumed]: unitRule(
    {
      unitId: 'contact',
      binId: 'exact',
      weaponType: 'exact',
      roundsConsumed: 'exact',
      roundsRemaining: 'exact',
    } satisfies Record<keyof IAmmoConsumedPayload, Field>,
    'exact',
  ),
  [GameEventType.CriticalHit]: subjectRule(
    { unit: 'unitId', attacker: 'sourceUnitId' },
    'identified',
    {
      unitId: 'contact',
      location: 'identified',
      sourceUnitId: { attacker: 'contact' },
      component: 'exact',
      count: 'exact',
    } satisfies Record<keyof ICriticalHitPayload, Field>,
  ),
  [GameEventType.CriticalHitResolved]: unitRule(
    {
      unitId: 'contact',
      location: 'exact',
      slotIndex: 'exact',
      componentType: 'exact',
      componentName: 'exact',
      weaponId: 'exact',
      ammoBinId: 'exact',
      hotLoaded: 'exact',
      linkedCriticalWeaponId: 'exact',
      linkedCriticalWeaponName: 'exact',
      explosionDamage: 'exact',
      cargoDamage: 'exact',
      effect: 'exact',
      destroyed: 'exact',
      clearableTurretJam: 'exact',
      blastFollows: 'exact',
      missing: 'exact',
      breached: 'exact',
      edgePointsRemaining: 'exact',
      rolls: COMMAND_DICE,
    } satisfies Record<keyof ICriticalHitResolvedPayload, Field>,
    'exact',
  ),
  [GameEventType.LocationBreached]: unitRule(
    {
      unitId: 'contact',
      location: 'identified',
      roll: 'exact',
      target: 'exact',
      edgeTrigger: 'exact',
      edgePointsRemaining: 'exact',
      edgeSupersededRoll: 'exact',
      held: 'identified',
    } satisfies Record<keyof ILocationBreachedPayload, Field>,
    'identified',
  ),
  [GameEventType.LocationDestroyed]: unitRule(
    {
      unitId: 'contact',
      location: 'identified',
      cascadedTo: 'identified',
      viaTransfer: 'exact',
      blownOff: 'identified',
    } satisfies Record<keyof ILocationDestroyedPayload, Field>,
    'identified',
  ),
  [GameEventType.TransferDamage]: unitRule(
    {
      unitId: 'contact',
      fromLocation: 'exact',
      toLocation: 'exact',
      damage: 'exact',
    } satisfies Record<keyof ITransferDamagePayload, Field>,
    'exact',
  ),
  [GameEventType.ComponentDestroyed]: unitRule(
    {
      unitId: 'contact',
      location: 'exact',
      componentType: 'exact',
      slotIndex: 'exact',
      componentName: 'exact',
      ammoBinId: 'exact',
    } satisfies Record<keyof IComponentDestroyedPayload, Field>,
    'exact',
  ),
  [GameEventType.WeaponJamChanged]: unitRule(
    {
      unitId: 'contact',
      weaponId: 'exact',
      weaponName: 'exact',
      jammed: 'exact',
      roll: 'exact',
      targetNumber: 'exact',
      edgeTrigger: 'exact',
      edgePointsRemaining: 'exact',
    } satisfies Record<keyof IWeaponJamChangedPayload, Field>,
    'exact',
  ),
  [GameEventType.BlueShieldChecked]: unitRule(
    {
      unitId: 'contact',
      turnsUsed: 'exact',
      targetNumber: 'exact',
      roll: 'exact',
      burnedOut: 'exact',
    } satisfies Record<keyof IBlueShieldCheckedPayload, Field>,
    'exact',
  ),
  [GameEventType.RadicalHeatSinksChecked]: unitRule(
    {
      unitId: 'contact',
      uses: 'exact',
      targetNumber: 'exact',
      roll: 'exact',
      failed: 'exact',
    } satisfies Record<keyof IRadicalHeatSinksCheckedPayload, Field>,
    'exact',
  ),
  [GameEventType.CoolingFlawChecked]: unitRule(
    {
      unitId: 'contact',
      reason: 'exact',
      roll: 'exact',
      active: 'exact',
    } satisfies Record<keyof ICoolingFlawCheckedPayload, Field>,
    'exact',
  ),
  [GameEventType.NeuralInterfaceStateChanged]: unitRule(
    {
      unitId: 'contact',
      active: 'exact',
      turn: 'exact',
      reason: 'exact',
    } satisfies Record<keyof INeuralInterfaceStateChangedPayload, Field>,
    'exact',
  ),
  [GameEventType.MotiveDamaged]: unitRule(
    {
      unitId: 'contact',
      severity: 'exact',
      mpPenalty: 'exact',
      rolls: COMMAND_DICE,
    } satisfies Record<keyof IMotiveDamagedPayload, Field>,
    'exact',
  ),
  [GameEventType.MotivePenaltyApplied]: unitRule(
    {
      unitId: 'contact',
      previousCruiseMP: 'exact',
      newCruiseMP: 'exact',
      newFlankMP: 'exact',
    } satisfies Record<keyof IMotivePenaltyAppliedPayload, Field>,
    'exact',
  ),
  [GameEventType.VehicleImmobilized]: unitRule(
    {
      unitId: 'contact',
      cause: 'exact',
    } satisfies Record<keyof IVehicleImmobilizedPayload, Field>,
    'identified',
  ),
  [GameEventType.TurretLocked]: unitRule(
    {
      unitId: 'contact',
      secondary: 'exact',
    } satisfies Record<keyof ITurretLockedPayload, Field>,
    'exact',
  ),
  [GameEventType.VehicleCrewStunned]: unitRule(
    {
      unitId: 'contact',
      phasesStunned: 'exact',
    } satisfies Record<keyof IVehicleCrewStunnedPayload, Field>,
    'exact',
  ),
  [GameEventType.VTOLCrashCheck]: unitRule(
    {
      unitId: 'contact',
      altitude: 'contact',
      fallDamage: 'exact',
      result: 'contact',
      altitudeAfter: 'contact',
      targetNumber: 'exact',
      roll: 'exact',
      facing: 'contact',
    } satisfies Record<keyof IVTOLCrashCheckPayload, Field>,
    'identified',
  ),
  [GameEventType.TrooperKilled]: unitRule(
    {
      unitId: 'contact',
      trooperIndex: 'exact',
      survivingTroopers: 'exact',
    } satisfies Record<keyof ITrooperKilledPayload, Field>,
    'identified',
  ),
  [GameEventType.SquadEliminated]: unitRule({
    unitId: 'contact',
  } satisfies Record<keyof ISquadEliminatedPayload, Field>),
};
