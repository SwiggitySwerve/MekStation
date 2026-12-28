import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import {
  GamePhase,
  type IAmmoSlotState,
  type IGameSession,
} from '@/types/gameplay';
import { isReactiveArmorSlotName } from '@/utils/equipment/unhittableSlots';
import { entryAt } from '@/utils/indexed';

import type { CriticalHitEvent } from './criticalHitResolution';
import type { D6Roller } from './diceTypes';

import {
  cappedExplosionField,
  caseProtectionForLocation,
  resolveAmmoExplosion,
  resolveBattleMechAmmoExplosionPilotDamage,
  resolveExplosionDamage,
} from './ammoTracking';
import { lostThisPhase } from './criticalHitResolution/phaseLosses';
import {
  explosionPhaseDamageField,
  PILOT_DEATH_WOUND_THRESHOLD,
  consciousnessOptions,
  resolvePilotConsciousnessCheck,
} from './damage';
import { ejectionEvents, hasAutomaticSeat } from './ejection';
import {
  createAmmoConsumedEvent,
  createAmmoExplosionEvent,
  createPilotHitEvent,
} from './gameEvents';
import { appendLocationDamageEvents } from './gameSessionAttackResolution.locationEvents';
import { appendNeuralFeedbackEvents } from './gameSessionAttackResolution.neuralFeedback';
import {
  appendUnitDestroyedEvent,
  buildDamageStateFromUnit,
  emitCriticalEvents,
} from './gameSessionAttackResolutionHelpers';
import { appendEvent } from './gameSessionCore';
import { appendReactiveArmorBlast } from './gameSessionPhysicalLocationDamage';
import { dumpingBinsHit } from './gameState/ammoDump';
import { isRiscPulseModuleName } from './riscPulseModule';

/**
 * The loaded explosive bin a critical slot names. A slot with no bin id takes
 * the first such bin in its location.
 */
export function findExplodingAmmoBin(
  ammoState: Record<string, IAmmoSlotState>,
  location: string,
  ammoBinId?: string,
): IAmmoSlotState | undefined {
  if (ammoBinId !== undefined) {
    const bin = ammoState[ammoBinId];
    return bin && bin.remainingRounds > 0 && bin.isExplosive ? bin : undefined;
  }

  return Object.values(ammoState).find(
    (bin) =>
      bin.location === location && bin.remainingRounds > 0 && bin.isExplosive,
  );
}

/** The slot left with a limb that was blown off, so nothing in it explodes. */
export const wentWithLimb = (
  event: CriticalHitEvent,
): event is Extract<CriticalHitEvent, { type: 'critical_hit_resolved' }> & {
  readonly payload: { readonly missing: true };
} => event.type === 'critical_hit_resolved' && event.payload.missing === true;

function criticalExplosionBin(
  event: CriticalHitEvent,
  unit: IGameSession['currentState']['units'][string],
): IAmmoSlotState | undefined {
  if (event.type !== 'critical_hit_resolved') return undefined;
  const payload = event.payload;
  if (payload.componentType !== 'ammo' || !payload.destroyed) {
    return undefined;
  }

  return findExplodingAmmoBin(
    unit.ammoState ?? {},
    payload.location,
    payload.ammoBinId,
  );
}

function appendExplosionDamageCascade<Log extends ICombatLog>(
  session: Log,
  unitId: string,
  location: string,
  totalDamage: number,
  phase: GamePhase,
  d6Roller: D6Roller,
  rollCriticals: boolean,
): { readonly session: Log; readonly unitDestroyed: boolean } {
  const unit = entryAt(session.currentState.units, unitId);
  const damageResult = resolveExplosionDamage({
    rollCriticals,
    unit,
    damageState: buildDamageStateFromUnit(unit, phase),
    location,
    totalDamage,
    d6Roller,
    optionalRules: session.config.optionalRules,
    lostThisPhase: lostThisPhase(
      session.events,
      unitId,
      session.currentState.turn,
      phase,
    ),
  });
  const turn = session.currentState.turn;
  let currentSession = appendLocationDamageEvents({
    session,
    damageResult,
    previousDestroyedLocations: unit.destroyedLocations,
    turn,
    unitId,
    phase,
    extraFields: explosionPhaseDamageField,
  });

  // The surviving structure's criticals, and any further ammunition they hit.
  const criticalEvents = damageResult.criticalEvents ?? [];
  currentSession = emitCriticalEvents(
    currentSession,
    criticalEvents,
    turn,
    unitId,
    { phase },
  );
  currentSession = appendCritInducedAmmoExplosionEvents({
    session: currentSession,
    criticalEvents,
    targetId: unitId,
    d6Roller,
    phase,
  });
  currentSession = appendNeuralFeedbackEvents({
    session: currentSession,
    damageResult,
    turn,
    targetId: unitId,
    phase,
  });

  return {
    session: currentSession,
    unitDestroyed: damageResult.result.unitDestroyed && !unit.destroyed,
  };
}

function appendExplosionPilotDamage<Log extends ICombatLog>(
  session: Log,
  unitId: string,
  totalExplosionDamage: number,
  phase: GamePhase,
  d6Roller: D6Roller,
): { readonly session: Log; readonly pilotDestroyed: boolean } {
  const unit = session.currentState.units[unitId];
  // A crew that has left takes no more hits (TWGameManager.java:19004).
  if (!unit || unit.hasEjected) {
    return { session, pilotDestroyed: false };
  }

  const wounds = resolveBattleMechAmmoExplosionPilotDamage({
    totalDamage: totalExplosionDamage,
    pilotAbilities: unit.abilities,
    optionalRules: session.config.optionalRules,
  });
  if (wounds <= 0) {
    return { session, pilotDestroyed: false };
  }

  const totalWounds = unit.pilotWounds + wounds;
  const consciousnessCheck = resolvePilotConsciousnessCheck(
    totalWounds,
    wounds,
    unit.abilities,
    d6Roller,
    unit.pilotToughness,
    consciousnessOptions(unit, session.currentState.turn, phase),
  );
  const consciousnessPassed =
    unit.pilotConscious &&
    (consciousnessCheck.conscious ?? true) &&
    totalWounds < PILOT_DEATH_WOUND_THRESHOLD;
  const currentSession = appendEvent(
    session,
    createPilotHitEvent(
      session.id,
      session.events.length,
      session.currentState.turn,
      phase,
      unitId,
      wounds,
      totalWounds,
      'ammo_explosion',
      consciousnessCheck.consciousnessCheckRequired,
      consciousnessPassed,
      consciousnessCheck,
    ),
  );

  return {
    session: currentSession,
    pilotDestroyed: totalWounds >= PILOT_DEATH_WOUND_THRESHOLD,
  };
}

/** One ammunition bin explodes: by a critical hit, by heat, or while dumped. */
export function appendAmmoBinExplosionEvents<Log extends ICombatLog>(input: {
  readonly session: Log;
  readonly unitId: string;
  readonly bin: IAmmoSlotState;
  readonly source: 'CritInduced' | 'HeatInduced' | 'DumpingHit';
  readonly phase: GamePhase;
  readonly d6Roller: D6Roller;
}): Log {
  const { bin, d6Roller, phase, unitId } = input;
  const unit = input.session.currentState.units[unitId];
  if (!unit || unit.destroyed || typeof bin.damagePerRound !== 'number') {
    return input.session;
  }

  const explosion = resolveAmmoExplosion(
    unit.ammoState ?? {},
    bin.binId,
    bin.damagePerRound,
    caseProtectionForLocation(unit, bin.location),
  );
  if (!explosion || explosion.totalDamage <= 0) return input.session;

  const turn = input.session.currentState.turn;
  let session = appendEvent(
    input.session,
    createAmmoExplosionEvent(
      input.session.id,
      input.session.events.length,
      turn,
      phase,
      unitId,
      explosion.location,
      explosion.totalDamage,
      input.source,
      {
        binId: explosion.binId,
        weaponType: explosion.weaponType,
        roundsDestroyed: bin.remainingRounds,
        caseProtection: explosion.caseProtection,
        ...cappedExplosionField(
          input.session.config.optionalRules,
          explosion.totalDamage,
          explosion.caseProtection,
        ),
      },
    ),
  );
  session = appendEvent(
    session,
    createAmmoConsumedEvent(
      session.id,
      session.events.length,
      turn,
      phase,
      unitId,
      explosion.binId,
      explosion.weaponType,
      bin.remainingRounds,
      0,
    ),
  );

  return appendInternalExplosion(
    session,
    unitId,
    explosion.location,
    explosion.totalDamage,
    phase,
    d6Roller,
  );
}

/** Explode each bin being dumped when damage lands on a rear torso. */
export function appendDumpingAmmoExplosions<Log extends ICombatLog>(input: {
  readonly session: Log;
  readonly unitId: string;
  readonly locations: readonly string[];
  readonly phase: GamePhase;
  readonly d6Roller: D6Roller;
}): Log {
  const { locations, session, unitId } = input;
  const unit = session.currentState.units[unitId];
  if (!unit) return session;
  return dumpingBinsHit(unit, locations).reduce(
    (log, bin) =>
      appendAmmoBinExplosionEvents({
        ...input,
        session: log,
        bin,
        source: 'DumpingHit',
      }),
    session,
  );
}

/**
 * What an explosion does from inside: damage, criticals, then pilot hits. With
 * an automatic seat the pilot is hit first and leaves before the damage
 * (TWGameManager.java:24690-24712, TWDamageManager.java:780-787).
 */
function appendInternalExplosion<Log extends ICombatLog>(
  session: Log,
  unitId: string,
  location: string,
  totalDamage: number,
  phase: GamePhase,
  d6Roller: D6Roller,
  rollCriticals = true,
): Log {
  const turn = session.currentState.turn;
  const hurt = (log: Log) =>
    appendExplosionPilotDamage(log, unitId, totalDamage, phase, d6Roller);
  const seatFires = hasAutomaticSeat(
    entryAt(session.currentState.units, unitId),
    session.config.optionalRules,
  );
  const first = seatFires ? hurt(session) : { session, pilotDestroyed: false };
  const cascade = appendExplosionDamageCascade(
    seatFires
      ? ejectionEvents(first.session, unitId, {
          reason: 'automatic',
          d6Roller,
        }).reduce(appendEvent<Log>, first.session)
      : session,
    unitId,
    location,
    totalDamage,
    phase,
    d6Roller,
    rollCriticals,
  );
  const pilot = seatFires
    ? { session: cascade.session, pilotDestroyed: first.pilotDestroyed }
    : hurt(cascade.session);
  if (!cascade.unitDestroyed && !pilot.pilotDestroyed) return pilot.session;

  return appendUnitDestroyedEvent(pilot.session, {
    turn,
    phase,
    unitId,
    cause: pilot.pilotDestroyed ? 'pilot_death' : 'ammo_explosion',
  });
}

export function appendCritInducedAmmoExplosionEvents<
  Log extends ICombatLog,
>(input: {
  readonly session: Log;
  readonly criticalEvents: readonly CriticalHitEvent[];
  readonly targetId: string;
  readonly d6Roller: D6Roller;
  readonly phase?: GamePhase;
}): Log {
  let session = input.session;

  for (const criticalEvent of input.criticalEvents) {
    const unit = session.currentState.units[input.targetId];
    if (!unit || unit.destroyed) break;
    if (wentWithLimb(criticalEvent)) continue;

    if (
      criticalEvent.type === 'critical_hit_resolved' &&
      isReactiveArmorSlotName(criticalEvent.payload.componentName)
    ) {
      session = appendReactiveArmorBlast(
        session,
        input.targetId,
        criticalEvent.payload.location,
        input.phase ?? GamePhase.WeaponAttack,
        input.d6Roller,
      );
      continue;
    }

    // Equipment explodes like ammunition (TWGameManager.java:24495-24690).
    if (
      criticalEvent.type === 'critical_hit_resolved' &&
      criticalEvent.payload.componentType !== 'ammo' &&
      criticalEvent.payload.explosionDamage
    ) {
      const { location, explosionDamage } = criticalEvent.payload;
      session = appendInternalExplosion(
        session,
        input.targetId,
        location,
        explosionDamage,
        input.phase ?? GamePhase.WeaponAttack,
        input.d6Roller,
        // TWGameManager.java:24643-24646: a pulse module's blast does damage
        // only.
        !isRiscPulseModuleName(criticalEvent.payload.componentName),
      );
      continue;
    }

    const bin = criticalExplosionBin(criticalEvent, unit);
    if (!bin) continue;
    session = appendAmmoBinExplosionEvents({
      session,
      unitId: input.targetId,
      bin,
      source: 'CritInduced',
      phase: input.phase ?? GamePhase.WeaponAttack,
      d6Roller: input.d6Roller,
    });
  }

  return session;
}
