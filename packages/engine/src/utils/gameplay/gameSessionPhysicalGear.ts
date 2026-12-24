import type { IPhysicalAttackDeclaredPayload } from '@/types/gameplay';

import {
  type CombatLocation,
  GamePhase,
  type IGameSession,
  type IHexGrid,
} from '@/types/gameplay';
/**
 * What the gear of either unit adds to a resolved melee attack: spikes answer
 * the striker, and a retractable blade checks for a critical and may break.
 */
import { entryAt } from '@/utils/indexed';

import type { D6Roller } from './diceTypes';

import { emitCriticalEvents } from './gameSessionAttackResolutionHelpers';
import { appendPhysicalCriticalChecks } from './gameSessionPhysicalCriticals';
import {
  appendPhysicalLocationDamage,
  resolvePhysicalLocationDamage,
} from './gameSessionPhysicalLocationDamage';
import {
  rollMeleeHitLocation,
  type IPhysicalAttackResult,
} from './physicalAttacks';
import { strikingLimb } from './physicalAttacks/kickLeg';
import {
  bladeCriticalLocations,
  rollRetractableBladeBreak,
} from './physicalAttacks/retractableBlade';
import { hasWorkingSpikes, spikedBlow } from './physicalAttacks/spikes';

type SessionUnitState = IGameSession['currentState']['units'][string];

/** One resolved melee attack whose damage is being recorded. */
export interface IAppendPhysicalAttackDamageEventsOptions {
  readonly session: IGameSession;
  readonly turn: number;
  readonly payload: IPhysicalAttackDeclaredPayload;
  readonly result: IPhysicalAttackResult;
  readonly attackerState: SessionUnitState;
  readonly targetState: SessionUnitState;
  readonly d6Roller: D6Roller;
  readonly grid?: IHexGrid;
}

/**
 * What the spikes of `wearerId` do before a blow reaches it: damage to the
 * other unit, and the damage left over. The charger wears them too when its
 * own charge damage lands.
 */
export function appendSpikeRetaliation(
  options: IAppendPhysicalAttackDamageEventsOptions,
  wearerId: string,
  location: CombatLocation,
  damage: number,
): { readonly session: IGameSession; readonly damage: number } {
  const { payload } = options;
  const strikerId =
    wearerId === payload.targetId ? payload.attackerId : payload.targetId;
  const { units } = options.session.currentState;
  const blow = spikedBlow({
    attackType: payload.attackType,
    wearer: units[wearerId]?.criticalSlotManifest,
    location,
    damage,
    striker: units[strikerId]?.criticalSlotManifest,
    limb: strikingLimb(
      payload.attackType,
      payload.limb,
      units[strikerId],
      units[wearerId],
    ),
  });
  let { session } = options;
  for (const hurt of blow.retaliation) {
    session = appendPhysicalLocationDamage({
      session,
      turn: options.turn,
      unitId: strikerId,
      sourceUnitId: wearerId,
      d6Roller: options.d6Roller,
      damageResult: resolvePhysicalLocationDamage(
        session,
        entryAt(session.currentState.units, strikerId),
        hurt.location,
        hurt.damage,
        options.d6Roller,
        // No impact to the armor: a HitData without a kind (:16415-16445).
        null,
      ),
    });
  }
  return { session, damage: blow.damage };
}

/** A push does no damage, but the spikes it lands on still hurt the arms. */
export function appendPushSpikeEvents(
  options: IAppendPhysicalAttackDamageEventsOptions,
): IGameSession {
  const { payload, result, session } = options;
  const target = session.currentState.units[payload.targetId];
  if (
    !result.hit ||
    payload.attackType !== 'push' ||
    !target ||
    !hasWorkingSpikes(target.criticalSlotManifest)
  ) {
    return session;
  }
  const { location } = rollMeleeHitLocation('punch', {
    defender: target,
    turn: options.turn,
    d6Roller: options.d6Roller,
    arc: result.hitArc,
  });
  return appendSpikeRetaliation(options, payload.targetId, location, 0).session;
}

export function appendBladeBreakEvents(
  options: IAppendPhysicalAttackDamageEventsOptions,
): IGameSession {
  const { payload, result, turn } = options;
  const session = appendPhysicalCriticalChecks(options.session, {
    unitId: payload.targetId,
    sourceUnitId: payload.attackerId,
    d6Roller: options.d6Roller,
    locations: bladeCriticalLocations(
      payload.attackType,
      result.hit,
      result.hitLocation,
      options.session.currentState.units[payload.targetId],
    ),
  });
  const unit = session.currentState.units[payload.attackerId];
  const broken = rollRetractableBladeBreak({
    attackType: payload.attackType,
    hit: result.hit,
    unitId: payload.attackerId,
    manifest: unit?.criticalSlotManifest,
    limb: payload.limb,
    d6Roller: options.d6Roller,
  });
  if (!broken) return session;
  return emitCriticalEvents(session, [broken], turn, payload.attackerId, {
    phase: GamePhase.PhysicalAttack,
  });
}
