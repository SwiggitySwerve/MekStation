/**
 * One turn's swarm hit on a vehicle (MegaMek 48fcb2f64): a random side
 * (ComputeToHit.java:1239-1256, ToHitData.java:189-195), then that side of the
 * vehicle's own hit table, with its armor, motive and critical rules.
 */

import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import {
  GameEventType,
  GamePhase,
  type IHexGrid,
  type VehicleAttackDirection,
} from '@/types/gameplay';

import { type D6Roller, roll2d6 } from '../diceTypes';
import { createSwarmDamageEvent } from '../gameEvents';
import { appendEvent } from '../gameSessionEvents';
import { resolveNativeAttackHitEvents } from '../nativeAttackHitEvents';
import { effectiveSessionGrid } from '../sessionTerrain';

/** `ToHitData` sides 0 to 3, in order. */
const SIDES: readonly VehicleAttackDirection[] = [
  'front',
  'rear',
  'left',
  'right',
];

/** One of four sides, each as likely: two dice make 36 even outcomes. */
function randomSide(d6Roller: D6Roller): VehicleAttackDirection {
  const tens = d6Roller() - 1;
  return SIDES[(tens * 6 + d6Roller() - 1) % SIDES.length] ?? 'front';
}

/** Record the squad's hit on the vehicle it rides and what it did there. */
export function appendVehicleSwarmHit<Log extends ICombatLog>(
  session: Log,
  hit: {
    readonly squadId: string;
    readonly hostId: string;
    readonly damage: number;
    /** A squad's hit rolls for a critical; a platoon's does not. */
    readonly critical: boolean;
    readonly d6Roller: D6Roller;
    readonly grid?: IHexGrid;
  },
): Log {
  const { squadId, hostId, damage, critical, d6Roller } = hit;
  const { units, turn } = session.currentState;
  const target = units[hostId];
  if (!target) return session;
  const phase = GamePhase.WeaponAttack;
  const side = randomSide(d6Roller);
  const events =
    resolveNativeAttackHitEvents({
      gameId: session.id,
      turn,
      phase,
      history: session.events,
      roster: session.units,
      attackerId: squadId,
      attackerPosition: units[squadId]?.position,
      targetId: hostId,
      targetState: target,
      weaponId: 'swarm',
      weaponData: {
        weaponId: 'swarm',
        weaponName: 'Swarm attack',
        damage,
        heat: 0,
      },
      attackRollTotal: 0,
      toHitNumber: 0,
      attackDirection: side,
      diceRoller: () => roll2d6(d6Roller),
      d6Roller,
      grid: effectiveSessionGrid(session, hit.grid),
      swarm: { critical },
    }) ?? [];
  const struck = events.find(
    (event) => 'location' in event.payload && 'damage' in event.payload,
  );
  const location =
    struck && 'location' in struck.payload
      ? String(struck.payload.location)
      : side;
  const recorded = appendEvent(
    session,
    createSwarmDamageEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn,
      phase,
      unitId: squadId,
      targetUnitId: hostId,
      damage,
      locationLabel: location,
    }),
  );
  // Numbered after the swarm's own event.
  // A swarm has no shot to report: its own damage event is the strike.
  return events
    .filter((event) => event.type !== GameEventType.AttackResolved)
    .reduce<Log>(
      (current, event) =>
        appendEvent(current, { ...event, sequence: current.events.length }),
      recorded,
    );
}
