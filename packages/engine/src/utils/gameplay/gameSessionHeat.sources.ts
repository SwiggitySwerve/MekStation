import { BASE_HEAT_SINKS } from '@/constants/heat';
import {
  GameEventType,
  GamePhase,
  type IAMSInterceptionPayload,
  type IHexAttackResolvedPayload,
  type IAttackDeclaredPayload,
  type IEnvironmentalConditions,
  type IGameEvent,
  type IGameSession,
} from '@/types/gameplay';
import { entryAt } from '@/utils/indexed';
import { logger } from '@/utils/logger';

import type {
  HeatDissipationBreakdown,
  HeatSourceTotals,
  HeatPhaseUnit,
  HeatPhaseUnitContext,
  HeatPhaseUnitState,
} from './gameSessionHeat.types';

import { isStrafing } from './aerospace/strafing';
import { analyzeTurnAttackLifecycle } from './attackResolutionLifecycle';
import { isRepresentedAerospaceAirborne } from './combatAirborne';
import { coolantPodUse } from './coolantPods';
import { tracksHeat } from './damage/plasmaCannon';
import {
  externalHeatTaken,
  hasIntactHeatDissipatingArmor,
} from './damage/targetHeat';
import { empInterferenceHeat } from './empInterference';
import { calculateEnvironmentalHeatModifier } from './environmentalModifiers';
import { fireCrossingHeat } from './fireCrossing';
import { flawedCoolingHeat } from './flawedCooling';
import {
  createAmmoConsumedEvent,
  createHeatDissipatedEvent,
  createHeatGeneratedEvent,
} from './gameEvents';
import { appendEvent } from './gameSessionCore';
import {
  ppcCapacitorHeat,
  vibrobladeHeat,
} from './gameState/switchedEquipmentState';
import {
  getWaterCoolingBonus,
  workingHeatSinkCapacity,
  partialWingHeatCapacity,
  legHeatSinkCapacity,
  engineHitHeat,
  stealthArmorHeat,
} from './heat';
import {
  declaredMovementHeatForUnit,
  movementHeatWaits,
  standUpTryHeat,
} from './movement/declaredHeat';
import {
  getWeaponCoolingHeatModifier,
  combatComputerCooling,
  getWeaponQuirks,
} from './quirkModifiers';
import {
  radicalHeatSinkCooling,
  radicalHeatSinkDamageHeat,
} from './radicalHeatSinks';
import { shockInterferenceHeat } from './tasers';
import { unitWaterDepth } from './unitInWater';

function applyWeaponCoolingQuirks(
  baseHeat: number,
  weaponId: string,
  weaponName: string | undefined,
  unitState: HeatPhaseUnitState,
  unit: HeatPhaseUnit,
): number {
  const weaponQuirks = unitState.weaponQuirks ?? unit.weaponQuirks;
  const quirks = [
    ...getWeaponQuirks(weaponQuirks, weaponId),
    ...(weaponName !== undefined
      ? getWeaponQuirks(weaponQuirks, weaponName)
      : []),
  ];

  return Math.max(0, baseHeat + getWeaponCoolingHeatModifier(quirks, baseHeat));
}

function weaponAttackHeat(
  weaponAttack: Pick<
    NonNullable<IAttackDeclaredPayload['weaponAttacks']>[number],
    'heat' | 'weaponId' | 'weaponName'
  >,
  unitState: HeatPhaseUnitState,
  unit: HeatPhaseUnit,
): number {
  return applyWeaponCoolingQuirks(
    weaponAttack.heat,
    weaponAttack.weaponId,
    weaponAttack.weaponName,
    unitState,
    unit,
  );
}

function firingHeatForUnit(
  turnEvents: readonly IGameEvent[],
  context: HeatPhaseUnitContext,
): number {
  let heatFromWeapons = 0;
  const turnLifecycle =
    context.turnLifecycle ??
    analyzeTurnAttackLifecycle(turnEvents, context.turn);
  const unitDeclarations = turnLifecycle.declarations.filter(
    (entry) =>
      (entry.attackerId || entry.declarationEvent.actorId) === context.unitId,
  );

  // A weapon heats a strafing aircraft once, whatever it fires at
  // (WeaponHandler.java:2075-2079).
  const strafed = new Set<string>();
  for (const declared of unitDeclarations) {
    const payload = declared.declarationEvent.payload as IAttackDeclaredPayload;
    if (!payload.weaponAttacks || payload.weaponAttacks.length === 0) {
      if (declared.wholeAttackRejected) {
        continue;
      }

      let unresolvedCompactSlots = 0;
      for (const slot of declared.slots) {
        if (slot.status === 'rejected') {
          continue;
        }
        if (slot.status === 'resolved' && slot.resolvedHeat !== undefined) {
          if (slot.resolvedHeat > 0) {
            heatFromWeapons += applyWeaponCoolingQuirks(
              slot.resolvedHeat,
              slot.weaponId,
              undefined,
              context.unitState,
              context.unit,
            );
          }
          continue;
        }
        unresolvedCompactSlots += 1;
      }

      if (unresolvedCompactSlots > 0) {
        logger.warn(
          `[gameSessionHeat] AttackDeclared event for unit "${context.unitId}" has ${unresolvedCompactSlots} unresolved compact weapon slot(s) without weaponAttacks or resolved heat - firing heat for those slot(s) accumulated as 0. Source: malformed legacy event.`,
        );
      }
      continue;
    }

    const seenOccurrences = new Map<string, number>();
    for (const weaponAttack of payload.weaponAttacks) {
      const occurrenceIndex = seenOccurrences.get(weaponAttack.weaponId) ?? 0;
      seenOccurrences.set(weaponAttack.weaponId, occurrenceIndex + 1);
      const slot = declared.slots.find(
        (candidate) =>
          candidate.weaponId === weaponAttack.weaponId &&
          candidate.occurrenceIndex === occurrenceIndex,
      );
      if (
        slot?.status === 'rejected' ||
        (slot === undefined && declared.wholeAttackRejected) ||
        // The shot reports no heat: a Streak launcher that failed to lock on.
        slot?.resolvedHeat === 0
      ) {
        continue;
      }
      if (payload.strafing) {
        if (strafed.has(weaponAttack.weaponId)) continue;
        strafed.add(weaponAttack.weaponId);
      }

      heatFromWeapons += weaponAttackHeat(
        weaponAttack,
        context.unitState,
        context.unit,
      );
    }
  }

  // A shot at a hex carries its heat, 0 when the weapon held its fire.
  for (const event of turnEvents) {
    if (
      event.turn !== context.turn ||
      (event.type !== GameEventType.HexAttackResolved &&
        event.type !== GameEventType.ArtilleryFired)
    )
      continue;
    const shot = event.payload as Pick<
      IHexAttackResolvedPayload,
      'attackerId' | 'weaponId' | 'weaponName' | 'heat'
    >;
    if (shot.attackerId !== context.unitId || !(shot.heat > 0)) continue;
    if (isStrafing(context.unitState)) {
      if (strafed.has(shot.weaponId)) continue;
      strafed.add(shot.weaponId);
    }
    heatFromWeapons += weaponAttackHeat(shot, context.unitState, context.unit);
  }

  // Anti-missile fire has no declaration; its event carries the heat.
  for (const event of turnEvents) {
    if (
      event.turn !== context.turn ||
      event.type !== GameEventType.AMSInterception
    )
      continue;
    const { defenderId, amsWeaponId, heat } =
      event.payload as IAMSInterceptionPayload;
    // The cooling quirks of the mount count (MissileWeaponHandler.java:580-582).
    if (defenderId === context.unitId && heat) {
      heatFromWeapons += applyWeaponCoolingQuirks(
        heat,
        amsWeaponId,
        undefined,
        context.unitState,
        context.unit,
      );
    }
  }

  return (
    heatFromWeapons +
    radicalHeatSinkDamageHeat(context.unitState, heatFromWeapons > 0) +
    ppcCapacitorHeat(context.unitState) +
    vibrobladeHeat(context.unitState)
  );
}

function collectHeatSourceTotals(
  turnEvents: readonly IGameEvent[],
  context: HeatPhaseUnitContext,
): HeatSourceTotals {
  const unitPosition = context.unitState.position;
  // Nothing on the ground reaches an aircraft in the air
  // (HeatResolver.java:253-258).
  const groundHeat = isRepresentedAerospaceAirborne(context.unitState)
    ? 0
    : Math.max(
        0,
        context.options?.getEnvironmentHeatEffect?.(
          context.unitId,
          unitPosition,
        ) ?? 0,
      );
  // HeatResolver.java:416-427.
  const heatFromEnvironment = hasIntactHeatDissipatingArmor(context.unitState)
    ? Math.floor(groundHeat / 2)
    : groundHeat;

  const heatFromStandingUp = standUpTryHeat(turnEvents, context.unitState);

  return {
    heatFromMovement:
      (declaredMovementHeatForUnit(turnEvents, context.unitId) ?? 0) +
      heatFromStandingUp,
    heatFromStandingUp,
    heatFromWeapons: firingHeatForUnit(turnEvents, context),
    heatFromEngine: engineHitHeat(context.unitState),
    heatFromStealthArmor: stealthArmorHeat(context.unitState),
    heatFromEmpInterference: empInterferenceHeat(context.unitState),
    heatFromShock: shockInterferenceHeat(context.unitState),
    heatFromFlawedCooling: flawedCoolingHeat(context.unitState),
    heatFromEnvironment,
    heatFromOutside: externalHeatTaken(
      context.unitState,
      heatFromEnvironment,
      fireCrossingHeat(turnEvents, context.unitState, context.options?.board),
    ),
  };
}

function appendPositiveHeatGeneratedEvents(
  session: IGameSession,
  context: HeatPhaseUnitContext,
  totals: HeatSourceTotals,
): IGameSession {
  const waits = movementHeatWaits(session.currentState);
  const sources = [
    {
      amount: totals.heatFromMovement,
      source: 'movement' as const,
      addsToRunningHeat: waits,
    },
    {
      amount: totals.heatFromWeapons,
      source: 'firing' as const,
      addsToRunningHeat: true,
    },
    {
      amount: totals.heatFromEngine,
      source: 'engine_hit' as const,
      addsToRunningHeat: true,
    },
    {
      amount: totals.heatFromStealthArmor,
      source: 'stealth_armor' as const,
      addsToRunningHeat: true,
    },
    {
      amount: totals.heatFromEmpInterference,
      source: 'emp_interference' as const,
      addsToRunningHeat: true,
    },
    {
      amount: totals.heatFromShock,
      source: 'shock_interference' as const,
      addsToRunningHeat: true,
    },
    {
      amount: totals.heatFromFlawedCooling,
      source: 'flawed_cooling' as const,
      addsToRunningHeat: true,
    },
    {
      amount: totals.heatFromEnvironment,
      source: 'environment' as const,
      addsToRunningHeat: true,
    },
    {
      amount: totals.heatFromOutside,
      source: 'external' as const,
      addsToRunningHeat: true,
    },
  ];

  // Only 'Mechs and aerospace fighters keep heat (Entity.java:6046-6047).
  if (!tracksHeat(context.unitState)) return session;

  let currentSession = session;
  // An older battle has the move in the unit's heat already, not its tries to
  // stand.
  let runningHeat =
    context.unitState.heat + (waits ? 0 : totals.heatFromStandingUp);

  for (const source of sources) {
    if (source.amount <= 0) {
      continue;
    }
    if (source.addsToRunningHeat) {
      runningHeat += source.amount;
    }

    currentSession = appendEvent(
      currentSession,
      createHeatGeneratedEvent(
        currentSession.id,
        currentSession.events.length,
        context.turn,
        GamePhase.Heat,
        context.unitId,
        source.amount,
        source.source,
        runningHeat,
      ),
    );
  }

  return currentSession;
}

function calculateHeatDissipation(
  context: HeatPhaseUnitContext,
  battleConditions: IEnvironmentalConditions | undefined,
  heatMade: number,
  heatToSink: number,
): HeatDissipationBreakdown {
  const workingSinks =
    (context.unit.heatSinks ?? BASE_HEAT_SINKS) -
    (context.unitState.componentDamage?.heatSinksDestroyed ?? 0);
  const sinkCapacity = workingHeatSinkCapacity(
    context.unit.heatSinks ?? BASE_HEAT_SINKS,
    context.unit.heatSinkType,
    context.unitState.componentDamage?.heatSinksDestroyed,
  );
  const baseDissipation =
    sinkCapacity +
    partialWingHeatCapacity(
      context.unitState,
      context.unitState.criticalSlotManifest,
      context.options?.environmentalConditions ?? battleConditions,
    ) +
    radicalHeatSinkCooling(context.unitState, workingSinks);
  const waterDepth = isRepresentedAerospaceAirborne(context.unitState)
    ? 0
    : unitWaterDepth(context.options?.board, context.unitState);
  const waterBonus = getWaterCoolingBonus(
    waterDepth,
    sinkCapacity,
    context.unitState.prone,
    legHeatSinkCapacity(context.unitState),
  );
  const environmentalModifier = calculateEnvironmentalHeatModifier(
    context.options?.environmentalConditions ?? battleConditions,
    hasIntactHeatDissipatingArmor(context.unitState),
  );
  const heatGenerationReduction = combatComputerCooling(
    context.unitState,
    heatMade,
  );
  const withoutPod = Math.max(
    0,
    baseDissipation +
      waterBonus +
      environmentalModifier +
      heatGenerationReduction,
  );
  const podUse = coolantPodUse(
    context.unitState,
    heatToSink - withoutPod,
    workingSinks,
  );

  return {
    baseDissipation,
    waterBonus,
    environmentalModifier,
    heatGenerationReduction,
    podUse,
    totalDissipation: withoutPod + (podUse?.cooling ?? 0),
  };
}

export function appendHeatSourcesAndDissipation(
  session: IGameSession,
  context: HeatPhaseUnitContext,
  turnEvents: readonly IGameEvent[],
): IGameSession {
  // A battle saved by an older version can hold a vehicle that has heat; that
  // still cools away.
  if (!tracksHeat(context.unitState) && context.unitState.heat === 0) {
    return session;
  }
  const totals = collectHeatSourceTotals(turnEvents, context);
  const heatGeneratedSession = appendPositiveHeatGeneratedEvents(
    session,
    context,
    totals,
  );
  const currentHeatBeforeDissipation = entryAt(
    heatGeneratedSession.currentState.units,
    context.unitId,
  ).heat;
  const breakdown = calculateHeatDissipation(
    context,
    session.config.environmentalConditions,
    Object.values(totals).reduce((sum, amount) => sum + amount, 0),
    currentHeatBeforeDissipation,
  );
  const newHeat = Math.max(
    0,
    currentHeatBeforeDissipation - breakdown.totalDissipation,
  );

  const cooledSession = appendEvent(
    heatGeneratedSession,
    createHeatDissipatedEvent(
      heatGeneratedSession.id,
      heatGeneratedSession.events.length,
      context.turn,
      context.unitId,
      breakdown.totalDissipation,
      newHeat,
      {
        baseDissipation: breakdown.baseDissipation,
        waterBonus: breakdown.waterBonus,
        environmentalModifier: breakdown.environmentalModifier,
        heatGenerationReduction: breakdown.heatGenerationReduction,
        ...(breakdown.podUse && { coolantPod: breakdown.podUse.cooling }),
      },
    ),
  );
  if (!breakdown.podUse) return cooledSession;
  const { binId, weaponType } = breakdown.podUse.pod;
  return appendEvent(
    cooledSession,
    createAmmoConsumedEvent(
      cooledSession.id,
      cooledSession.events.length,
      context.turn,
      GamePhase.Heat,
      context.unitId,
      binId,
      weaponType,
      1,
      0,
    ),
  );
}
