import type {
  IGameEvent,
  IGameState,
  IHexGrid,
  IAttackResolvedPayload,
  CombatLocation,
  IAmmoSlotState,
  FiringArc,
} from '@/types/gameplay';
import type {
  AimedLocation,
  CalledShot,
} from '@/types/gameplay/CombatLocationTypes';
import type { WeaponFireMode } from '@/types/gameplay/IndirectFireInterfaces';
import type { UnitDestroyedCause } from '@/types/gameplay/UnitDestroyedCause';
import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution/types';
import type { ILOSDamageableCoverProvider } from '@/utils/gameplay/lineOfSight';

import { GamePhase } from '@/types/gameplay';
import { getFrontCombatLocation } from '@/types/gameplay/CombatLocationHelpers';
import { atmRound } from '@/utils/gameplay/ammoTracking/state';
import { armorPiercingCriticalModifier } from '@/utils/gameplay/armorPiercing';
import {
  isPopUpMineLauncher,
  popUpMineMekHit,
} from '@/utils/gameplay/battlearmor/popUpMines';
import { buildDefaultComponentDamageState } from '@/utils/gameplay/componentDamage';
import {
  checkTACTrigger,
  processTAC,
} from '@/utils/gameplay/criticalHitResolution';
import { humanTroCriticalModifier } from '@/utils/gameplay/criticalHitResolution/humanTro';
import { lostThisPhase } from '@/utils/gameplay/criticalHitResolution/phaseLosses';
import {
  armorNegatedHit,
  hardenedCriticalModifier,
  phaseDamageOf,
  resolveDamage,
  takeOffLocation,
} from '@/utils/gameplay/damage';
import { withImpHits } from '@/utils/gameplay/damage/improvedMagneticPulse';
import { resolveNeuralFeedback } from '@/utils/gameplay/damage/neuralFeedback';
import {
  popUpMineCriticalModifier,
  weaponHitKind,
} from '@/utils/gameplay/damage/specialArmor';
import {
  hitEffect,
  withFlames,
  withTargetHeat,
} from '@/utils/gameplay/damage/targetHeat';
import { isFragmentationBin } from '@/utils/gameplay/fragmentation';
import {
  determineCalledHitLocation,
  determineHitLocation,
} from '@/utils/gameplay/hitLocation';
import {
  getPrototypeCriticalHitModifier,
  resolveLowProfileGlancingHit,
} from '@/utils/gameplay/quirkModifiers';
import { criticalSlotsNow } from '@/utils/gameplay/weaponExplosion';
import { entryAt } from '@/utils/indexed';

import type { IWeapon } from '../../ai/types';

import { tryResolveNativeRunnerHit } from '../SimulationRunner.nativeUnits';
import {
  applyDamageResultToState,
  buildDamageState,
} from '../SimulationRunnerState';
import { rollMountJam } from './mountJam';
import { emitNeuralFeedbackPilotEvent } from './neuralFeedbackEvents';
import { appendAttackResolvedEvent } from './utils';
import {
  applyCritAmmoExplosions,
  applyDumpingAmmoExplosions,
} from './weaponAttackAmmoExplosions';
import { shelterRunnerBlows } from './weaponAttackDamageableCover';
import { emitCritEvents } from './weaponAttackHelpers';
import {
  applyDamageThresholdPSR,
  consumeWeaponAmmo,
  emitDamageChainEvents,
  emitHeadHitPilotEvent,
  emitUnitDestroyedEvent,
} from './weaponAttackHitResolution.helpers';
import {
  resolveWeaponHitEarlyReturn,
  resolveZeroProjectileWeaponHit,
} from './weaponAttackHitResolutionEarlyReturns';
import {
  applyEquipmentCriticalEventsToState,
  applyHitLocationEdgePoints,
  persistDamageManifest,
  resolveWeaponHitDamage,
} from './weaponAttackHitResolutionState';
import {
  applyCriticalPSRTriggers,
  applyLegDamagePSR,
} from './weaponAttackPsrTriggers';

/**
 * Resolve a single confirmed weapon hit against a target unit: roll the
 * hit location, apply damage (with crit dispatch), emit the full event
 * chain (`AttackResolved` → `AmmoConsumed` → `DamageApplied` /
 * `LocationDestroyed` / `TransferDamage` → crit events → `AmmoExplosion`
 * → `PilotHit` → `UnitDestroyed`), and queue any 20+-damage piloting
 * skill roll. The cohesive sub-steps (ammo consumption, damage-chain
 * emission, pilot-hit, kill detection, PSR queueing) are delegated to
 * `weaponAttackHitResolution.helpers.ts`. Returns the updated game state.
 */
export function resolveWeaponHit(options: {
  currentState: IGameState;
  events: IGameEvent[];
  gameId: string;
  unitId: string;
  targetId: string;
  weaponId: string;
  weapon: IWeapon;
  ammoWeaponType?: string;
  /** The bin the shot's round came from. */
  roundBin?: IAmmoSlotState;
  /** The shot already drew its round for an earlier group of projectiles. */
  ammoSpent?: boolean;
  projectileCount?: number;
  /** `Heat` for a shot that heats the target instead of damaging it. */
  mode?: WeaponFireMode;
  attackRoll: number;
  toHitNumber: number;
  firingArc: FiringArc;
  /**
   * Whether the target is in partial cover. When true, a hit whose
   * hit-location roll lands on a leg is converted to a miss (Total Warfare
   * p. 53) — the cover absorbs the shot.
   */
  partialCover: boolean;
  /** The shot reaches the legs and nothing else. */
  onlyLegs?: boolean;
  /** The location of the target the shot was aimed at. */
  aimedLocation?: AimedLocation;
  calledShotDirection?: CalledShot;
  damageableCoverProvider?: ILOSDamageableCoverProvider;
  grid?: IHexGrid;
  /**
   * Whether the target is hull-down. Front-arc leg hit-location rolls are
   * redirected before the partial-cover leg-miss conversion.
   */
  hullDown?: boolean;
  d6Roller: () => number;
  optionalRules?: readonly string[];
  getOrSeedManifest: (id: string) => CriticalSlotManifest;
  manifestsByUnit?: Map<string, CriticalSlotManifest>;
  weaponsByUnit?: ReadonlyMap<string, readonly IWeapon[]>;
}): IGameState {
  let { currentState } = options;
  const {
    attackRoll,
    d6Roller,
    events,
    firingArc,
    gameId,
    grid,
    getOrSeedManifest,
    manifestsByUnit,
    partialCover,
    damageableCoverProvider,
    hullDown,
    optionalRules,
    ammoWeaponType,
    projectileCount,
    targetId,
    toHitNumber,
    unitId,
    weapon,
    weaponId,
    weaponsByUnit,
  } = options;

  if (projectileCount === 0) {
    return resolveZeroProjectileWeaponHit({
      currentState,
      events,
      gameId,
      unitId,
      targetId,
      weaponId,
      weapon,
      ammoWeaponType,
      projectileCount,
      attackRoll,
      toHitNumber,
      firingArc,
    });
  }

  const mine = isPopUpMineLauncher(weaponId, weapon.name);
  // A building takes its part of a hit on a unit inside it, before that unit's
  // own damage. The 'Mech path does it once cover has had its say.
  const shelter = (damage: number) => {
    // A mine goes off inside the building.
    if (!(damage > 0) || options.mode === 'Heat' || mine) return damage;
    const sheltered = shelterRunnerBlows({
      state: currentState,
      events,
      gameId,
      grid,
      phase: GamePhase.WeaponAttack,
      attackerId: unitId,
      targetId,
      damages: [damage],
    });
    currentState = sheltered.state;
    return sheltered.damages[0] ?? damage;
  };
  const { combatState: native, unitQuirks } = entryAt(
    currentState.units,
    targetId,
  );
  const glancing = resolveLowProfileGlancingHit({
    // A mine has no shot that could glance off.
    targetQuirks: mine ? undefined : unitQuirks,
    attackRoll,
    toHitNumber,
    damage: weapon.damage,
    projectileResolved: projectileCount !== undefined,
  });
  const reaching = native ? shelter(glancing.damage) : weapon.damage;
  const harmless = weapon.damage === 0 && isFragmentationBin(options.roundBin);
  if (harmless || (native && reaching === 0 && glancing.damage > 0)) {
    appendAttackResolvedEvent({
      events,
      gameId,
      turn: currentState.turn,
      payload: {
        attackerId: unitId,
        targetId,
        weaponId,
        roll: attackRoll,
        toHitNumber,
        hit: true,
        damage: 0,
        heat: weapon.heat,
        attackerArc: firingArc,
      },
      actorId: unitId,
    });
    return consumeWeaponAmmo({
      currentState,
      events,
      gameId,
      attackerId: unitId,
      weapon,
      ammoWeaponType,
      ammoSpent: options.ammoSpent,
    });
  }
  const nativeState = tryResolveNativeRunnerHit({
    ...options,
    currentState,
    weapon: { ...weapon, damage: reaching },
    glancingModifier: glancing.criticalHitModifier,
  });
  if (nativeState) return nativeState;

  const { calledShotDirection: called } = options;
  const hitOptions = {
    hullDown: hullDown ?? false,
    ...(options.aimedLocation && {
      aimed: { location: options.aimedLocation },
    }),
    isTripod: currentState.units[targetId]?.isTripod,
    edge: {
      edgePointsRemaining: currentState.units[targetId]?.edgePointsRemaining,
      pilotAbilities: currentState.units[targetId]?.abilities ?? [],
      turn: currentState.turn,
      unitId: targetId,
    },
  };
  const hitLocationResult = mine
    ? popUpMineMekHit(firingArc)
    : called === 'high' || called === 'low'
      ? determineCalledHitLocation(called, firingArc, d6Roller, hitOptions)
      : determineHitLocation(firingArc, d6Roller, hitOptions);
  const location = hitLocationResult.location;
  currentState = applyHitLocationEdgePoints(
    currentState,
    targetId,
    hitLocationResult.edgePointsRemaining,
  );

  const earlyResolution = resolveWeaponHitEarlyReturn({
    currentState,
    events,
    gameId,
    unitId,
    targetId,
    weaponId,
    weapon,
    ammoWeaponType,
    ammoSpent: options.ammoSpent,
    projectileCount,
    attackRoll,
    toHitNumber,
    firingArc,
    location,
    partialCover,
    onlyLegs: options.onlyLegs,
    damageableCoverProvider,
    grid,
    d6Roller,
    optionalRules,
  });
  if (earlyResolution.resolved) return earlyResolution.currentState;
  currentState = earlyResolution.currentState;

  const { damage: shotDamage, lowProfileCriticalHitModifier } =
    resolveWeaponHitDamage({
      baseDamage: weapon.damage,
      isINarcExplosiveAmmo: earlyResolution.isINarcExplosiveAmmo,
      location,
      target: mine ? undefined : currentState.units[targetId],
      attackRoll,
      toHitNumber,
      projectileCount,
    });

  const damageReaching = shelter(shotDamage);
  const stopped = shotDamage > 0 && damageReaching === 0;

  // Before the hit's own damage (TWDamageManager.java:950-960).
  if (!stopped)
    currentState = applyDumpingAmmoExplosions(
      {
        events,
        gameId,
        targetId,
        unitId,
        d6Roller,
        weaponsByUnit,
        manifestsByUnit,
        optionalRules,
      },
      currentState,
      [location],
    );

  const targetBefore = entryAt(currentState.units, targetId);
  const { damage, targetHeat } = hitEffect(
    withFlames(
      currentState.units[unitId],
      {
        weaponId: weapon.id,
        weaponName: weapon.name,
        damage: damageReaching,
        mode: options.mode,
      },
      shotDamage,
    ),
    targetBefore,
    location,
    d6Roller,
    optionalRules,
  );
  // The building stopped all of it: nothing is struck, though heat still lands.
  if (stopped) {
    appendWeaponHitResolvedEvent({
      events,
      gameId,
      turn: currentState.turn,
      unitId,
      targetId,
      weaponId,
      attackRoll,
      toHitNumber,
      location,
      damage,
      targetHeat,
      heat: weapon.heat,
      projectileCount,
      firingArc,
      hitLocationResult,
    });
    return consumeWeaponAmmo({
      currentState: withTargetHeat(currentState, targetId, targetHeat),
      events,
      gameId,
      attackerId: unitId,
      weapon,
      ammoWeaponType,
      ammoSpent: options.ammoSpent,
    });
  }
  const damageState = buildDamageState(
    targetBefore,
    currentState.phase,
    currentState.units[unitId]?.position,
  );

  // Thread a
  // `criticalContext` into the damage state so `resolveDamage`
  // dispatches `resolveCriticalHits` per location where the
  // 2d6 trigger crosses 8+. The context bundles the resolver's
  // required parameters (`unitId` / `manifest` / `componentDamage`) so
  // callers don't have to thread positional arguments.
  const targetManifest = criticalSlotsNow(
    targetBefore,
    getOrSeedManifest(targetId),
  );
  const targetComponentDamage =
    targetBefore.componentDamage ?? buildDefaultComponentDamageState();
  const criticalHitModifier =
    lowProfileCriticalHitModifier +
    humanTroCriticalModifier(currentState.units[unitId], targetBefore) +
    getPrototypeCriticalHitModifier(
      targetBefore.unitQuirks,
      targetBefore.unitType,
    );
  const lostBefore = lostThisPhase(
    events,
    targetId,
    currentState.turn,
    GamePhase.WeaponAttack,
  );
  const damageStateWithCtx = {
    ...damageState,
    turn: currentState.turn,
    criticalContext: {
      unitId: targetId,
      manifest: targetManifest,
      componentDamage: targetComponentDamage,
      criticalHitModifier,
      optionalRules,
      gyroType: targetBefore.gyroType,
      lostThisPhase: lostBefore,
    },
  };
  const damageResult = resolveDamage(
    damageStateWithCtx,
    location,
    damage,
    d6Roller,
    {
      hitKind: weaponHitKind(weaponId, weapon.name, options.roundBin),
      shields: true,
    },
  );
  let manifestAfterCriticals = damageResult.manifest ?? targetManifest;
  let componentDamageAfterCriticals =
    damageResult.componentDamage ?? targetComponentDamage;
  const criticalEventsAfterDamage = [...(damageResult.criticalEvents ?? [])];
  let damageStateAfterCriticals = damageResult.state;
  let { neuralFeedbackPilotDamage = [] } = damageResult;

  const tacLocation = checkTACTrigger(hitLocationResult.roll.total, firingArc);
  const [firstHit] = damageResult.result.locationDamages;
  // A hit without damage lists no location and scores no critical
  // (TWDamageManager.java:796).
  const extraRolls: (readonly [CombatLocation, number])[] = [];
  let { locationDamages } = damageResult.result;
  if (tacLocation && firstHit && !armorNegatedHit(firstHit))
    extraRolls.push([
      tacLocation,
      hardenedCriticalModifier(firstHit, targetBefore.armorTypeByLocation),
    ]);
  const extraRoll =
    popUpMineCriticalModifier(
      weaponId,
      weapon.name,
      location,
      targetBefore.armorTypeByLocation,
    ) ??
    armorPiercingCriticalModifier(
      options.roundBin,
      firstHit,
      targetBefore.armorTypeByLocation,
    );
  if (firstHit && !firstHit.destroyed && extraRoll !== undefined)
    extraRolls.push([firstHit.location as CombatLocation, extraRoll]);
  for (const [rollLocation, modifier] of extraRolls) {
    const tacResult = processTAC(
      targetId,
      rollLocation,
      manifestAfterCriticals,
      componentDamageAfterCriticals,
      d6Roller,
      {
        pilotAbilities: targetBefore.abilities ?? [],
        edgePointsRemaining: damageStateAfterCriticals.edgePointsRemaining,
        armor: damageStateAfterCriticals.armor,
        destroyedLocations: damageStateAfterCriticals.destroyedLocations,
        // This hit's own losses are not in the log yet.
        lostThisPhase: (at) =>
          lostBefore(at) ||
          locationDamages.some(
            (hit) =>
              hit.destroyed &&
              getFrontCombatLocation(hit.location as CombatLocation) === at,
          ) ||
          criticalEventsAfterDamage.some(
            ({ type, payload }) =>
              type === 'critical_hit_resolved' &&
              payload.destroyed &&
              payload.location === at,
          ),
        turn: currentState.turn,
        unitId: targetId,
        criticalHitModifier: criticalHitModifier + modifier,
        optionalRules,
        gyroType: targetBefore.gyroType,
        crewSeats: damageStateAfterCriticals.crewSeats,
      },
    );
    manifestAfterCriticals = tacResult.updatedManifest;
    componentDamageAfterCriticals = tacResult.updatedComponentDamage;
    criticalEventsAfterDamage.push(...tacResult.events);
    if (firstHit && (tacResult.locationBlownOff || tacResult.headDestroyed)) {
      const takenOff = takeOffLocation(damageStateAfterCriticals, firstHit);
      damageStateAfterCriticals = takenOff.state;
      locationDamages = [takenOff.hit, ...locationDamages.slice(1)];
    }
    if (tacResult.edgePointsRemaining !== undefined) {
      damageStateAfterCriticals = {
        ...damageStateAfterCriticals,
        edgePointsRemaining: tacResult.edgePointsRemaining,
      };
    }
    // `resolveDamage` rolled for the slots its own criticals hit.
    const feedback = resolveNeuralFeedback({
      state: damageStateAfterCriticals,
      locationDamages: [],
      criticalEvents: tacResult.events,
      roller: d6Roller,
    });
    damageStateAfterCriticals = feedback.state;
    neuralFeedbackPilotDamage = [
      ...neuralFeedbackPilotDamage,
      ...feedback.vdni,
    ];
  }

  const damageResultForCriticals = {
    ...damageResult,
    result: { ...damageResult.result, locationDamages },
    neuralFeedbackPilotDamage,
    state: damageStateAfterCriticals,
    manifest: manifestAfterCriticals,
    componentDamage: componentDamageAfterCriticals,
    criticalEvents:
      criticalEventsAfterDamage.length > 0
        ? criticalEventsAfterDamage
        : undefined,
  };

  // Persist the post-resolution manifest in the side table so the
  // next shot at this target sees already-destroyed slots and the
  // selection roll never re-rolls a destroyed slot.
  persistDamageManifest({
    manifestsByUnit,
    targetId,
    manifest: damageResultForCriticals.manifest,
  });

  currentState = applyDamageResultToState(
    currentState,
    targetId,
    damageResultForCriticals.state,
    damageResultForCriticals.result,
    damageResultForCriticals.componentDamage,
  );
  currentState = applyEquipmentCriticalEventsToState(
    currentState,
    targetId,
    damageResultForCriticals.criticalEvents,
  );
  const targetAfter = entryAt(currentState.units, targetId);

  const prevDamage = targetAfter.damageThisPhase ?? 0;
  currentState = {
    ...currentState,
    units: {
      ...currentState.units,
      [targetId]: {
        ...targetAfter,
        damageThisPhase:
          prevDamage +
          phaseDamageOf(damageResult.result.locationDamages, damage),
      },
    },
  };

  currentState = withTargetHeat(currentState, targetId, targetHeat);
  currentState = withImpHits(currentState, targetId, options.roundBin, damage);

  // Per `combat-resolution` delta: emit `AttackResolved` AFTER the
  // roll resolves. Hit-location is included only on hits per the
  // discriminated-union contract.
  appendWeaponHitResolvedEvent({
    events,
    gameId,
    turn: currentState.turn,
    unitId,
    targetId,
    weaponId,
    attackRoll,
    toHitNumber,
    location,
    damage,
    targetHeat,
    // A replayed pulse hit is known by the bin its round came from.
    impBinId:
      options.roundBin && atmRound(options.roundBin) === 'imp'
        ? options.roundBin.binId
        : undefined,
    heat: weapon.heat,
    projectileCount,
    firingArc,
    hitLocationResult,
  });

  // Decrement the firing weapon's ammo bin and emit `AmmoConsumed`
  // (non-energy weapons only). See `consumeWeaponAmmo`.
  currentState = consumeWeaponAmmo({
    currentState,
    events,
    gameId,
    attackerId: unitId,
    weapon,
    ammoWeaponType,
    ammoSpent: options.ammoSpent,
  });

  // Walk the ordered `locationDamages` chain and emit `DamageApplied` →
  // `LocationDestroyed` → `TransferDamage`. The side-torso → arm cascade
  // is detected off the pre/post-state `destroyedLocations` diff.
  const preDestroyedSet = new Set<string>(damageState.destroyedLocations);
  const newlyDestroyed =
    damageResultForCriticals.state.destroyedLocations.filter(
      (loc) => !preDestroyedSet.has(loc),
    );
  const mount = rollMountJam(
    currentState,
    targetId,
    damageResultForCriticals.result.locationDamages[0],
    d6Roller,
  );
  currentState = mount.state;
  emitDamageChainEvents({
    events,
    gameId,
    turn: currentState.turn,
    attackerId: unitId,
    targetId,
    damageResult: damageResultForCriticals,
    newlyDestroyed,
    jam: mount.jam,
  });

  // Emit the crit chain
  // produced by `resolveCriticalHits` (via `resolveDamage`). Causal
  // ordering: AFTER the full damage chain (DamageApplied →
  // LocationDestroyed → TransferDamage) and BEFORE the `UnitDestroyed`
  // event emitted below.
  let critUnitDestroyed = false;
  let critDestructionCause: UnitDestroyedCause | undefined = undefined;
  if (damageResultForCriticals.criticalEvents) {
    const emitted = emitCritEvents({
      events,
      gameId,
      turn: currentState.turn,
      attackerId: unitId,
      targetId,
      critEvents: damageResultForCriticals.criticalEvents,
      targetAlreadyDestroyed: targetBefore.destroyed,
      targetPilotingSkill: targetBefore.piloting,
    });
    critUnitDestroyed = emitted.unitDestroyed;
    critDestructionCause = emitted.destructionCause;
  }

  // When the resolver flagged an ammo slot as destroyed, emit `AmmoExplosion`
  // and cascade the explosion damage through the canonical transfer chain. May
  // itself destroy the unit.
  const ammoExplosionResult = applyCritAmmoExplosions({
    currentState,
    events,
    gameId,
    unitId,
    targetId,
    damageResult: damageResultForCriticals,
    d6Roller,
    weaponsByUnit,
    manifestsByUnit,
    optionalRules,
    critUnitDestroyed,
    critDestructionCause,
  });
  currentState = ammoExplosionResult.currentState;
  critUnitDestroyed = ammoExplosionResult.critUnitDestroyed;
  critDestructionCause = ammoExplosionResult.critDestructionCause;

  currentState = applyCriticalPSRTriggers(
    currentState,
    damageResultForCriticals.criticalEvents,
  );
  currentState = applyLegDamagePSR({
    currentState,
    events,
    gameId,
    targetId,
    damageResult: damageResultForCriticals,
  });

  // Emit `PilotHit` for raw head-hit wounds (suppressed when a
  // cockpit-crit already emitted one).
  emitHeadHitPilotEvent({
    events,
    gameId,
    turn: currentState.turn,
    attackerId: unitId,
    targetId,
    damageResult: damageResultForCriticals,
  });

  emitNeuralFeedbackPilotEvent({
    events,
    gameId,
    turn: currentState.turn,
    attackerId: unitId,
    targetId,
    damageResult: damageResultForCriticals,
    target: entryAt(currentState.units, targetId),
  });

  // Emit `UnitDestroyed` once if the shot killed the target, sourcing
  // the cause from crit destruction first, then raw damage.
  emitUnitDestroyedEvent({
    events,
    gameId,
    turn: currentState.turn,
    attackerId: unitId,
    targetId,
    targetWasDestroyed: targetBefore.destroyed,
    targetIsDestroyed: entryAt(currentState.units, targetId).destroyed,
    damageResult: damageResultForCriticals,
    critUnitDestroyed,
    critDestructionCause,
  });

  // Queue a 20+-damage piloting skill roll on the surviving target.
  currentState = applyDamageThresholdPSR(currentState, targetId);

  return currentState;
}

type WeaponHitLocationResult = ReturnType<typeof determineHitLocation>;

interface IAppendWeaponHitResolvedEventInput {
  readonly events: IGameEvent[];
  readonly gameId: string;
  readonly turn: number;
  readonly unitId: string;
  readonly targetId: string;
  readonly weaponId: string;
  readonly attackRoll: number;
  readonly toHitNumber: number;
  readonly location: string;
  readonly damage: number;
  readonly targetHeat: number | undefined;
  readonly impBinId?: string;
  readonly heat: number;
  readonly projectileCount: number | undefined;
  readonly firingArc: 'front' | 'left' | 'right' | 'rear';
  readonly hitLocationResult: WeaponHitLocationResult;
}

function appendWeaponHitResolvedEvent(
  options: IAppendWeaponHitResolvedEventInput,
): void {
  appendAttackResolvedEvent({
    events: options.events,
    gameId: options.gameId,
    turn: options.turn,
    payload: {
      attackerId: options.unitId,
      targetId: options.targetId,
      weaponId: options.weaponId,
      roll: options.attackRoll,
      toHitNumber: options.toHitNumber,
      hit: true,
      location: options.location,
      damage: options.damage,
      heat: options.heat,
      attackerArc: options.firingArc,
      ...optionalAttackResolvedField('targetHeat', options.targetHeat),
      ...optionalAttackResolvedField('ammoBinId', options.impBinId),
      ...optionalAttackResolvedField(
        'projectileCount',
        options.projectileCount,
      ),
      ...buildWeaponHitEdgePayload(options.hitLocationResult),
    },
    actorId: options.unitId,
  });
}

function buildWeaponHitEdgePayload(
  hitLocationResult: WeaponHitLocationResult,
): Partial<IAttackResolvedPayload> {
  const edgeSupersededRoll = hitLocationResult.supersededRoll
    ? hitLocationResult.supersededRoll.total
    : undefined;
  return {
    ...optionalAttackResolvedField('edgeReroll', hitLocationResult.edgeReroll),
    ...optionalAttackResolvedField(
      'edgeSuperseded',
      hitLocationResult.edgeSuperseded,
    ),
    ...optionalAttackResolvedField(
      'edgeTrigger',
      hitLocationResult.edgeTrigger,
    ),
    ...optionalAttackResolvedField(
      'edgePointsRemaining',
      hitLocationResult.edgePointsRemaining,
    ),
    ...optionalAttackResolvedField(
      'edgeSupersededLocation',
      hitLocationResult.supersededLocation,
    ),
    ...optionalAttackResolvedField('edgeSupersededRoll', edgeSupersededRoll),
  };
}

function optionalAttackResolvedField<K extends keyof IAttackResolvedPayload>(
  key: K,
  value: IAttackResolvedPayload[K] | undefined,
): Partial<IAttackResolvedPayload> {
  if (value === undefined) return {};
  return { [key]: value } as Pick<IAttackResolvedPayload, K>;
}
