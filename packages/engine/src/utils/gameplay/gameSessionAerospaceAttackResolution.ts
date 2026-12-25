import { GamePhase, type IUnitGameState } from '@/types/gameplay';
import { AerospaceArc } from '@/types/unit/AerospaceInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

/** Family-specific session seam: native aerospace resolvers in, replay events out.
 * No hit-location, damage, critical, control-roll or SI arithmetic lives here.
 */
import type { IAerospaceCriticalResult } from './aerospace/criticalHits';
import type { IGroundedDropshipHitResult } from './aerospace/groundedDropshipHit';
import type { D6Roller } from './diceTypes';
import type {
  INativeAttackHit,
  INativeHitEventWriter,
} from './nativeAttackHitEvents';

import {
  aerospaceResolveDamage,
  type IAerospaceDamageResult,
  type IAerospaceResolveDamageParams,
} from './aerospace/damage';
import { dispatchHitLocation, targetIsSmallCraft } from './aerospace/dispatch';
import { AerospaceEventType } from './aerospace/events';
import {
  AerospaceAttackDirection,
  arcArmorKey,
  getArcArmor,
  type IAerospaceCombatState,
} from './aerospace/state';
import { resolveAircraftExplosionPilotDamage } from './ammoTracking/pilotDamage';
import { PILOT_DEATH_WOUND_THRESHOLD } from './damage/constants';
import { resolvePilotConsciousnessCheck } from './damage/pilot';
import { tracksHeat } from './damage/plasmaCannon';
import { weaponHitKind } from './damage/specialArmor';
import { hitEffect, infernoTriples, isInfernoShot } from './damage/targetHeat';
import {
  createAttackResolvedEvent,
  createComponentDestroyedEvent,
  createCriticalHitResolvedEvent,
  createDamageAppliedEvent,
  createPilotHitEvent,
} from './gameEvents';
import { isDropShipUnit } from './unitFootprint';

/**
 * Inferno missiles on a conventional fighter: every third one of the turn takes
 * a point of structure, past the armor and without a critical
 * (TWGameManager.java:7651-7689). No location is rolled there; the damage is
 * recorded on the nose, whose armor stays as it is.
 */
function burnFighter(
  input: INativeAttackHit,
  state: IAerospaceCombatState,
  output: INativeHitEventWriter,
): 'damage' | undefined {
  const { missiles, triples } = infernoTriples(
    input.weaponData.damage,
    input.targetState.pendingExternalHeat,
  );
  emitAircraftHit(input, output, { damage: 0, targetHeat: missiles });
  if (triples === 0) return undefined;
  const newSI = Math.max(0, state.currentSI - triples);
  const destroyed = newSI === 0;
  const unitId = input.targetId;
  output.emit(
    createDamageAppliedEvent({
      gameId: output.gameId,
      sequence: output.nextSequence,
      turn: output.turn,
      unitId,
      sourceUnitId: input.attackerId,
      location: AerospaceArc.NOSE,
      damage: triples,
      armorRemaining: getArcArmor(state, AerospaceArc.NOSE),
      structureRemaining: newSI,
      locationDestroyed: destroyed,
      aerospaceState: {
        ...state,
        currentSI: newSI,
        ...(destroyed && { destroyed: true }),
      },
      aerospaceEvents: [
        {
          type: AerospaceEventType.SI_REDUCED,
          unitId,
          previousSI: state.currentSI,
          newSI,
          damageApplied: triples,
          // Nothing is halved: the hit's damage is what the structure lost.
          halvedFrom: triples,
        },
        ...(destroyed
          ? [
              {
                type: AerospaceEventType.UNIT_DESTROYED as const,
                unitId,
                cause: 'si_zero' as const,
              },
            ]
          : []),
      ],
    }),
  );
  return destroyed ? 'damage' : undefined;
}

function emitAircraftHit(
  input: INativeAttackHit,
  output: INativeHitEventWriter,
  hit: {
    readonly location?: string;
    readonly damage: number;
    readonly targetHeat?: number;
  },
): void {
  output.emit(
    createAttackResolvedEvent({
      gameId: output.gameId,
      sequence: output.nextSequence,
      turn: output.turn,
      attackerId: input.attackerId,
      targetId: input.targetId,
      weaponId: input.weaponId,
      roll: input.attackRollTotal,
      toHitNumber: input.toHitNumber,
      hit: true,
      ...hit,
      heat: input.weaponData.heat,
      attackerArc: input.attackDirection,
      ammoBinId: input.ammoBinId ?? null,
    }),
  );
}

export function emitAerospaceAttackHit(
  input: INativeAttackHit,
  state: IAerospaceCombatState,
  output: INativeHitEventWriter,
  groundedHit?: IGroundedDropshipHitResult,
): 'damage' | 'pilot_death' | undefined {
  const inferno = isInfernoShot(input.weaponData);
  const largeCraft = isDropShipUnit(input.targetState);
  if (inferno && !largeCraft && !tracksHeat(input.targetState))
    return burnFighter(input, state, output);
  const target = {
    unitType:
      targetIsSmallCraft(input.targetState) ||
      input.targetState.unitType === UnitType.DROPSHIP
        ? UnitType.SMALL_CRAFT
        : UnitType.AEROSPACE,
    isSpheroid: state.spheroid === true,
  };
  const diceRoller = input.d6Roller;
  const direction = {
    front: AerospaceAttackDirection.FRONT,
    rear: AerospaceAttackDirection.REAR,
    left: AerospaceAttackDirection.SIDE_LEFT,
    right: AerospaceAttackDirection.SIDE_RIGHT,
  }[input.attackDirection];
  const hit =
    groundedHit ??
    dispatchHitLocation({
      target,
      direction,
      options: { diceRoller },
    });
  if (!hit) throw new TypeError('Aerospace dispatch returned no hit location');
  // The unit keeps its armor and armor types by arc key, `leftWing`.
  const arcKey = arcArmorKey(hit.arc as Parameters<typeof arcArmorKey>[0]);
  // Large craft ignore infernos (TWGameManager.java:7690-7695).
  const ignored = largeCraft && inferno;
  const { damage, targetHeat } = hitEffect(
    ignored ? { ...input.weaponData, damage: 0 } : input.weaponData,
    input.targetState,
    arcKey,
    diceRoller,
  );
  emitAircraftHit(input, output, { location: hit.arc, damage, targetHeat });
  if (ignored) return undefined;
  return emitAerospaceDamage(
    {
      unitId: input.targetId,
      sourceUnitId: input.attackerId,
      state,
      arc: hit.arc,
      damage,
      armorType: input.targetState.armorTypeByLocation?.[arcKey],
      hitKind: input.areaEffect
        ? 'area-effect'
        : weaponHitKind(
            input.weaponId,
            input.weaponData.weaponName,
            input.attackerState?.ammoState?.[input.ammoBinId ?? ''],
          ),
      luckyHit: input.attackRollTotal === 12 && !input.laterHit,
      location: { direction: hit.direction, total: hit.roll.total },
      unit: input.targetState,
      diceRoller,
    },
    output,
  );
}

/** Damage alone can be applied without declaring a second attack. */
export function emitAerospaceDamage(
  params: IAerospaceResolveDamageParams & {
    readonly sourceUnitId: string;
    readonly unit?: IUnitGameState;
  },
  output: INativeHitEventWriter,
): 'damage' | 'pilot_death' | undefined {
  const resolved = aerospaceResolveDamage(params);
  output.emit(
    createDamageAppliedEvent({
      gameId: output.gameId,
      sequence: output.nextSequence,
      turn: output.turn,
      unitId: params.unitId,
      sourceUnitId: params.sourceUnitId,
      location: params.arc,
      damage: params.damage,
      armorRemaining: getArcArmor(resolved.state, params.arc),
      structureRemaining: resolved.state.currentSI,
      locationDestroyed: resolved.destroyedThisHit,
      aerospaceState: resolved.state,
      aerospaceEvents: resolved.events,
      edge: resolved.edge,
    }),
  );
  let unit = params.unit && { ...params.unit, ...pointsLeft(resolved.edge) };
  let killed = false;
  let sinks = 0;
  for (const critical of resolved.criticals) {
    emitLostParts(critical, { ...params, unit }, output, sinks);
    if (critical.category === 'heatSink') sinks += 1;
    if (critical.pilotHit === undefined || unit === undefined) continue;
    const pilot = emitPilotHit(
      critical.pilotHit,
      unit,
      output,
      params.diceRoller,
    );
    unit = pilot.unit;
    killed ||= pilot.killed;
  }
  if (resolved.destroyedThisHit) return 'damage';
  return killed ? 'pilot_death' : undefined;
}

/** The pilot's points after Edge was spent on the hit. */
function pointsLeft(
  edge: IAerospaceDamageResult['edge'],
): Pick<IUnitGameState, 'edgePointsRemaining'> {
  return edge ? { edgePointsRemaining: edge.edgePointsRemaining } : {};
}

/**
 * The gun or heat sink a critical took, recorded as every other unit records
 * one, so the unit's state stops firing it or cooling with it.
 */
function emitLostParts(
  { category, gun }: IAerospaceCriticalResult,
  params: IAerospaceResolveDamageParams & { readonly unit?: IUnitGameState },
  output: INativeHitEventWriter,
  /** Heat sinks this hit has taken already. */
  sinks: number,
): void {
  if (!gun && category !== 'heatSink') return;
  const { unitId } = params;
  // Keyed as the armor is, `leftWing`: the campaign carries a hit by it.
  const location = arcArmorKey(params.arc as Parameters<typeof arcArmorKey>[0]);
  const type = gun ? 'weapon' : 'heat_sink';
  const name = gun?.name ?? 'Heat Sink';
  const slot = gun
    ? 0
    : (params.unit?.componentDamage?.heatSinksDestroyed ?? 0) + sinks;
  const resolved = createCriticalHitResolvedEvent(
    output.gameId,
    output.nextSequence,
    output.turn,
    GamePhase.WeaponAttack,
    unitId,
    location,
    slot,
    type,
    name,
    gun ? 'weapon_destroyed' : 'heat_sink_destroyed',
    true,
    undefined,
    undefined,
    gun?.id,
  );
  output.emit(
    gun?.explosion === undefined
      ? resolved
      : {
          ...resolved,
          payload: { ...resolved.payload, explosionDamage: gun.explosion },
        },
  );
  output.emit(
    createComponentDestroyedEvent(
      output.gameId,
      output.nextSequence,
      output.turn,
      unitId,
      location,
      type,
      slot,
      name,
    ),
  );
}

/**
 * The wound of a crew critical or a gun's explosion, with the consciousness
 * roll it calls for (TWGameManager.java:21481-21519, :24640-24662). Returns the
 * unit with the wounded pilot, and whether it killed the pilot.
 */
function emitPilotHit(
  source: NonNullable<IAerospaceCriticalResult['pilotHit']>,
  unit: IUnitGameState,
  output: INativeHitEventWriter,
  d6Roller: D6Roller | undefined,
): { readonly unit: IUnitGameState; readonly killed: boolean } {
  const abilities = unit.abilities ?? [];
  const wounds =
    source === 'crew_critical'
      ? 1
      : resolveAircraftExplosionPilotDamage(abilities);
  if (wounds === 0) return { unit, killed: false };
  const totalWounds = unit.pilotWounds + wounds;
  const check = resolvePilotConsciousnessCheck(
    totalWounds,
    wounds,
    abilities,
    d6Roller,
    unit.pilotToughness,
    {
      edgePointsRemaining: unit.edgePointsRemaining,
      turn: output.turn,
      unitId: unit.id,
      pilotConscious: unit.pilotConscious,
    },
  );
  output.emit(
    createPilotHitEvent({
      gameId: output.gameId,
      sequence: output.nextSequence,
      turn: output.turn,
      phase: GamePhase.WeaponAttack,
      unitId: unit.id,
      wounds,
      totalWounds,
      source,
      consciousnessCheckRequired: check.consciousnessCheckRequired,
      consciousnessCheckPassed: check.conscious,
      edge: {
        edgeReroll: check.edgeReroll,
        edgeSuperseded: check.edgeSuperseded,
        edgeTrigger: check.edgeTrigger,
        edgePointsRemaining: check.edgePointsRemaining,
      },
    }),
  );
  return {
    unit: {
      ...unit,
      pilotWounds: totalWounds,
      pilotConscious: unit.pilotConscious && check.conscious !== false,
      edgePointsRemaining:
        check.edgePointsRemaining ?? unit.edgePointsRemaining,
    },
    killed: totalWounds >= PILOT_DEATH_WOUND_THRESHOLD,
  };
}
