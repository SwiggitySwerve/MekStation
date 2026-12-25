/**
 * The heat of a move counts from the Heat phase on. Until then the unit has
 * the MP, to-hit numbers and Triple Strength Myomer of the heat it began the
 * turn with (MegaMek 48fcb2f64 Entity.java:6125, HeatResolver.java:503).
 */
import type {
  IAttackDeclaredPayload,
  IGameCreatedPayload,
  IGameEvent,
  IHeatPayload,
} from '@/types/gameplay';

import {
  Facing,
  GameEventType,
  GamePhase,
  MovementType,
} from '@/types/gameplay';
import { createHeatGeneratedEvent } from '@/utils/gameplay/gameEvents';
import { deriveState } from '@/utils/gameplay/gameState';
import { heatToCome } from '@/utils/gameplay/heatToCome';
import { hexNeighbor } from '@/utils/gameplay/hexMath';

import { catalogBattle } from './catalogBattle';

const MARAUDER = 'battlemechs/3-succession-wars/standard/Marauder MAD-3R';

/** A Marauder that begins its move with `heat`, then runs one hex north. */
function ranAt(heat: number) {
  const battle = catalogBattle(MARAUDER, 6);
  const { attacker, session } = battle;
  while (session.getState().phase !== GamePhase.Movement) {
    session.advancePhase();
  }
  const { id, events } = session.getSession();
  const { turn } = session.getState();
  session.appendEvent(
    createHeatGeneratedEvent(
      id,
      events.length,
      turn,
      GamePhase.Movement,
      attacker.id,
      heat,
      'external',
      heat,
    ),
  );
  const { position } = session.getState().units[attacker.id]!;
  session.applyMovement(
    attacker.id,
    hexNeighbor(position, Facing.North),
    Facing.North,
    MovementType.Run,
  );
  const mech = () => session.getState().units[attacker.id]!;
  expect(mech().movementThisTurn).toBe(MovementType.Run);
  return { ...battle, mech };
}

const heatTotals = (events: readonly IGameEvent[], turn: number) =>
  events
    .filter(
      (event) =>
        event.turn === turn &&
        event.actorId === 'attacker' &&
        event.phase === GamePhase.Heat &&
        event.type === GameEventType.HeatGenerated,
    )
    .map((event) => event.payload as IHeatPayload)
    .map(({ source, amount, newTotal }) => ({ source, amount, newTotal }));

it('shoots with the heat the turn began with, not that of its run', () => {
  // 7 points give no penalty, the 9 after the run would.
  const { session, attacker, target, mech } = ranAt(7);
  expect(mech().heat).toBe(7);

  session.advancePhase();
  session.applyAttack(attacker.id, target.id, [attacker.weapons[0]!.id]);

  const declared = session
    .getSession()
    .events.findLast(({ type }) => type === GameEventType.AttackDeclared);
  const { modifiers } = declared!.payload as IAttackDeclaredPayload;
  expect(modifiers.find(({ source }) => source === 'heat')?.value).toBe(0);
});

it('adds the heat of the move in the Heat phase, once', () => {
  const { session } = ranAt(7);
  const { turn } = session.getState();
  while (session.getState().phase !== GamePhase.End) session.advancePhase();

  expect(heatTotals(session.getSession().events, turn)).toEqual([
    { source: 'movement', amount: 2, newTotal: 9 },
  ]);
});

it('tells the heat still to come until the Heat phase adds it', () => {
  const { session, attacker, target } = ranAt(4);
  const waiting = () => heatToCome(session.getSession(), attacker.id);
  expect(waiting()).toBe(2);

  session.advancePhase();
  const gun = attacker.weapons[0]!;
  expect(gun.heat).toBeGreaterThan(0);
  session.applyAttack(attacker.id, target.id, [gun.id]);
  expect(waiting()).toBe(2 + gun.heat);
  expect(heatToCome(session.getSession(), target.id)).toBe(0);

  while (session.getState().phase !== GamePhase.End) session.advancePhase();
  expect(waiting()).toBe(0);
});

it('plays a battle recorded before this as it was', () => {
  const { session, mech } = ranAt(7);
  const { id, events } = session.getSession();
  const { movementHeatWaits: _, ...opening } = events[0]!
    .payload as IGameCreatedPayload;
  const old = [{ ...events[0]!, payload: opening }, ...events.slice(1)];

  const oldState = deriveState(id, old);
  expect(oldState.units.attacker!.heat).toBe(9);
  expect(heatToCome({ events: old, currentState: oldState }, 'attacker')).toBe(
    0,
  );
  expect(deriveState(id, events).units.attacker!.heat).toBe(mech().heat);
});
