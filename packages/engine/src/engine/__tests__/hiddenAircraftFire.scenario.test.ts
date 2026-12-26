/** In a battle with hidden information the computer fires at what it sees. */
import { FogViewFold } from '@/lib/battle-session/fogView/fold';
import {
  GameEventType,
  GameSide,
  type IGameEvent,
  type IGameSession,
  type IGameState,
} from '@/types/gameplay';
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';

import { GameEngine } from '../GameEngine';
import { runSpectatorTurn } from '../spectatorTurn';
import { adapted, catalogBattle, pilot } from './catalogBattle';
import recorded from './hiddenAircraft.seed1.json';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const { Player, Opponent } = GameSide;

/** Seeds 1 and 6 had shots at aircraft that had flown out of range. */
it.each([1, 6])('no shot at a unit its players do not see, seed %i', (seed) => {
  const session = new GameEngine({
    seed,
    mapRadius: 17,
    turnLimit: 10,
    sequencedTurns: true,
    hidden: { fogOfWar: true, fogDetail: 'exact' },
  }).createInteractiveSession(
    [
      adapted('aerospace/Stuka STU-K5', Player, 'p0'),
      adapted(ATLAS, Player, 'p1'),
    ],
    [
      adapted('aerospace/Torrent Heavy Bomber', Opponent, 'o0'),
      adapted(ATLAS, Opponent, 'o1'),
    ],
    [
      pilot('p0', Player),
      pilot('p1', Player),
      pilot('o0', Opponent),
      pilot('o1', Opponent),
    ],
  );
  for (let turns = 0; !session.isGameOver() && turns < 900; turns++)
    runSpectatorTurn(session);

  const { id, events } = session.getSession();
  expect(events[0]?.payload).toMatchObject({ flightSight: true });
  const views = new Map(
    [Player, Opponent].map((audience) => [
      audience,
      new FogViewFold({ gameId: id, audience }),
    ]),
  );
  const shots: string[] = [];
  const unseen: string[] = [];
  for (const event of events) {
    if (event.type === GameEventType.AttackDeclared) {
      const { attackerId, targetId } = event.payload as {
        readonly attackerId: string;
        readonly targetId: string;
      };
      const view = views.get(attackerId.startsWith('p') ? Player : Opponent);
      const shot = `turn ${event.turn}: ${attackerId} at ${targetId}`;
      shots.push(shot);
      const shown = view?.current()?.state as Partial<IGameState> | undefined;
      if (shown?.fogView?.contacts[targetId]?.seen !== true) unseen.push(shot);
    }
    for (const view of views.values()) view.next(event);
  }
  expect(shots.some((shot) => /at .0$/.test(shot))).toBe(true);
  expect(unseen).toEqual([]);
});

/**
 * The aircraft flew over its target and on. A player is offered no target that
 * is out of sight, so the battle takes no such order either.
 */
it.each([
  [9, GameEventType.AttackDeclared],
  [12, GameEventType.AttackInvalid],
])('a strike by one that flew %i hexes on: %s', (away, answer) => {
  const { session, attacker, target } = catalogBattle(
    'aerospace/Stuka STU-K5',
    1,
    ATLAS,
    [],
    { fogOfWar: true },
  );
  const held = session as unknown as { session: IGameSession };
  const { currentState } = held.session;
  const { attacker: striker, target: struck } = currentState.units;
  if (striker?.combatState?.kind !== 'aero') throw new Error('No aircraft');
  const { state } = striker.combatState;
  const { q, r } = struck!.position;
  // It came from the south, one hex short of the target, and flew on north.
  const path = Array.from({ length: away + 2 }, (_, i) => ({
    q,
    r: r + 1 - i,
  }));
  const flown = {
    ...currentState,
    units: {
      ...currentState.units,
      attacker: {
        ...striker,
        position: path.at(-1)!,
        combatState: {
          kind: 'aero' as const,
          state: {
            ...state,
            flight: { ...state.flight!, path, facings: path.map(() => 0) },
          },
        },
      },
    },
  };
  stampFoldRevision(flown, held.session.events);
  held.session = { ...held.session, currentState: flown };
  const before = held.session.events.length;
  session.applyAttack(attacker.id, target.id, [attacker.weapons![0]!.id]);
  const [answered] = held.session.events.slice(before);
  expect(answered?.type).toBe(answer);
  if (answer === GameEventType.AttackInvalid)
    expect(answered?.payload).toMatchObject({ reason: 'TargetNotVisible' });
});

// First eleven events from 7fa4f95712, seed 1 above. The Stuka just left range.
it.each([false, true])(
  'measures sight by the recorded opening (flight sight: %s)',
  (marked) => {
    const events = recorded as unknown as IGameEvent[];
    const fold = new FogViewFold({
      gameId: events[0]!.gameId,
      audience: Opponent,
    });
    const shown = events.flatMap((event) =>
      fold.next(
        marked && event.sequence === 0
          ? ({
              ...event,
              payload: { ...event.payload, flightSight: true },
            } as IGameEvent)
          : event,
      )
        ? [event.sequence]
        : [],
    );
    expect(shown).toEqual([0, 1, 2, 3, 4, 6, 7, 8, 10]);
    expect(
      (fold.current()?.state as Partial<IGameState>).fogView?.contacts.p0?.seen,
    ).toBe(marked);
  },
);
