import type { IHitLocationEdgeSpend } from '@/types/gameplay/GameSessionAttackEvents';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import {
  type CombatLocation,
  GamePhase,
  type IGameSession,
  type IHexCoordinate,
  type IHexGrid,
  type IPhysicalAttackDeclaredPayload,
} from '@/types/gameplay';
import { entryAt } from '@/utils/indexed';

import type { ArmorHitKind } from './damage/specialArmor';
import type { D6Roller } from './diceTypes';

import { shelterSessionBlows } from './buildingShelter';
import { reactiveArmorBlast } from './criticalHitResolution/resolverState';
import {
  phaseDamageField,
  resolveDamage as resolveDamagePipeline,
} from './damage';
import { SPIKES_BROKEN } from './damage/spikeBreakage';
import { mountJamRoll } from './directionalTorsoMounts';
import { createDamageAppliedEvent } from './gameEvents';
import { appendDumpingAmmoExplosions } from './gameSessionAttackResolution.ammoExplosions';
import { emitPilotAndDestructionEvents } from './gameSessionAttackResolution.damageEvents';
import {
  buildDamageStateFromUnit,
  emitCriticalEvents,
} from './gameSessionAttackResolutionHelpers';
import { appendEvent } from './gameSessionCore';
import { appendPhysicalCriticalChecks } from './gameSessionPhysicalCriticals';
import { splitPhysicalDamageIntoClusters } from './physicalAttacks';

type SessionUnitState = IGameSession['currentState']['units'][string];

type PhysicalDamageResult = ReturnType<typeof resolveDamagePipeline>;

interface IAppendDamageAppliedEventsOptions<Log extends ICombatLog> {
  readonly session: Log;
  readonly turn: number;
  readonly unitId: string;
  readonly damageResult: PhysicalDamageResult;
  /** Version 4 only: attacker credited on critical preludes. */
  readonly sourceUnitId: string;
  /** Version 4 only: injected roller for the critical determinations. */
  readonly d6Roller: D6Roller;
  readonly criticalHitModifier?: number;
  /** An Edge reroll that moved the damage here. */
  readonly edge?: IHitLocationEdgeSpend;
  /**
   * Set for damage that is not a melee hit, such as a mine: events carry this
   * phase, and head hits, criticals and destruction are resolved in every
   * battle, because no older producer recorded this damage without them.
   */
  readonly phase?: GamePhase;
}

/**
 * Damage of one melee hit, with its head-hit and neural-feedback rolls taken
 * from the battle dice. Critical hits are left to `appendPhysicalLocationDamage`,
 * so no critical is rolled that no event records: version 4 (`sequencedTurns`)
 * determines them there, and producers 1-3 never recorded any.
 *
 * The hit is an impact unless the caller says otherwise with `null`.
 */
export function resolvePhysicalLocationDamage(
  session: ICombatLog,
  unitState: SessionUnitState,
  location: CombatLocation,
  damage: number,
  d6Roller: D6Roller,
  hitKind: ArmorHitKind | null = 'physical',
  attackerPosition?: IHexCoordinate,
): PhysicalDamageResult {
  return resolveDamagePipeline(
    {
      ...buildDamageStateFromUnit(
        unitState,
        session.currentState.phase,
        attackerPosition,
      ),
      turn: session.currentState.turn,
    },
    location,
    damage,
    d6Roller,
    {
      rollCriticalHits: false,
      hitKind: hitKind ?? undefined,
      shields: true,
    },
  );
}

function criticalCheckLocations(
  damageResult: PhysicalDamageResult,
): readonly CombatLocation[] {
  return damageResult.result.locationDamages
    .filter((damage) => damage.structureDamage > 0 && !damage.destroyed)
    .map((damage) => damage.location as CombatLocation);
}

export function appendPhysicalLocationDamage<Log extends ICombatLog>(
  options: IAppendDamageAppliedEventsOptions<Log>,
): Log {
  let currentSession = options.session;
  const sequenced =
    currentSession.currentState.sequencedTurns === true ||
    options.phase !== undefined;
  const phase = options.phase ?? GamePhase.PhysicalAttack;

  for (const [
    index,
    locationDamage,
  ] of options.damageResult.result.locationDamages.entries()) {
    currentSession = appendEvent(
      currentSession,
      createDamageAppliedEvent({
        gameId: currentSession.id,
        sequence: currentSession.events.length,
        turn: options.turn,
        unitId: options.unitId,
        ...(sequenced ? { phase } : {}),
        location: locationDamage.location,
        damage: locationDamage.damage,
        ...phaseDamageField(locationDamage),
        armorRemaining: locationDamage.armorRemaining,
        structureRemaining: locationDamage.structureRemaining,
        locationDestroyed: locationDamage.destroyed,
        ...(index === 0
          ? {
              edge: options.edge,
              ...mountJamRoll(
                currentSession.currentState.units[options.unitId],
                locationDamage,
                options.d6Roller,
              ),
            }
          : {}),
      }),
    );
  }

  // After the blow's damage events, which carry the armor it left.
  currentSession = appendDumpingAmmoExplosions({
    session: currentSession,
    unitId: options.unitId,
    locations: options.damageResult.result.locationDamages.map(
      (damage) => damage.location,
    ),
    phase,
    d6Roller: options.d6Roller,
  });

  // Spikes that broke are recorded in every battle: the damage that broke
  // them is new to it.
  if (!sequenced) {
    return emitCriticalEvents(
      currentSession,
      (options.damageResult.criticalEvents ?? []).filter(
        (event) =>
          event.type === 'critical_hit_resolved' &&
          event.payload.effect === SPIKES_BROKEN,
      ),
      options.turn,
      options.unitId,
      { phase },
    );
  }

  // Engine slots that went with a side torso.
  currentSession = emitCriticalEvents(
    currentSession,
    options.damageResult.criticalEvents ?? [],
    options.turn,
    options.unitId,
    {
      phase,
      sourceUnitId: options.sourceUnitId,
      emitCriticalHitPrelude: true,
    },
  );

  // Events follow dice order: head-hit and VDNI consciousness rolls happen
  // inside resolveDamage, then each internal-structure breach gets one normal
  // critical determination from the physical critical owner.
  currentSession = emitPilotAndDestructionEvents({
    session: currentSession,
    turn: options.turn,
    targetId: options.unitId,
    phase,
    damageResult: options.damageResult,
  });
  return appendPhysicalCriticalChecks(currentSession, {
    unitId: options.unitId,
    sourceUnitId: options.sourceUnitId,
    d6Roller: options.d6Roller,
    locations: criticalCheckLocations(options.damageResult),
    criticalHitModifier: options.criticalHitModifier,
    phase,
  });
}

/**
 * The blows of a physical attack as they reach the target, 5-point groups for a
 * charge or death from above, on a session that has recorded what a building
 * around the target took.
 */
export function shelteredPhysicalBlows(
  session: IGameSession,
  grid: IHexGrid | undefined,
  attack: {
    readonly targetId: string;
    readonly attackType: IPhysicalAttackDeclaredPayload['attackType'];
  },
  damage: number,
): { session: IGameSession; clusters: readonly number[] } {
  const clusters =
    attack.attackType === 'charge' || attack.attackType === 'dfa'
      ? splitPhysicalDamageIntoClusters(damage)
      : [damage];
  const sheltered = shelterSessionBlows(
    session,
    grid,
    GamePhase.PhysicalAttack,
    {
      targetId: attack.targetId,
      physicalAttack: attack.attackType,
      damages: clusters,
    },
  );
  return {
    session: sheltered.session,
    clusters: sheltered.damages.filter((left) => left > 0),
  };
}

/** Exploding Reactive armor: ordinary damage, each part with its own events. */
export function appendReactiveArmorBlast<Log extends ICombatLog>(
  session: Log,
  unitId: string,
  location: string,
  phase: GamePhase,
  d6Roller: D6Roller,
): Log {
  const { armor } = entryAt(session.currentState.units, unitId);
  return reactiveArmorBlast(armor, location).reduce((log, hit) => {
    const unit = entryAt(log.currentState.units, unitId);
    if (unit.destroyed) return log;
    return appendPhysicalLocationDamage({
      session: log,
      turn: log.currentState.turn,
      unitId,
      sourceUnitId: unitId,
      d6Roller,
      phase,
      damageResult: resolvePhysicalLocationDamage(
        log,
        unit,
        hit.location,
        hit.damage,
        d6Roller,
        null,
      ),
    });
  }, session);
}
