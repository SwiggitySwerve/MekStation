import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameSession,
  type IUnitGameState,
} from '@/types/gameplay';
import {
  getActivePhaseUnitId,
  phaseLockedActors,
} from '@/utils/gameplay/gameSessionActivation';
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';
/**
 * An aircraft that its own thrust destroys, or whose pilot it knocks out, in a
 * battle whose units act in turn: it is out of the order at once, and its move
 * still ends.
 */
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import type { InteractiveSession } from '../InteractiveSession';

import { GameEngine } from '../GameEngine';
import { adapted, pilot } from './catalogBattle';
import { fighter, STRAFER } from './strafing.test-helpers';

const MECH = 'battlemechs/2-star-league/standard/Atlas AS7-D';

/** The fighter's turn to move in a live battle, all dice showing `die`. */
function itsTurn(
  change: (unit: IUnitGameState) => IUnitGameState,
  die = 1,
): InteractiveSession {
  const session = new GameEngine({
    seed: 1,
    mapRadius: 8,
    turnLimit: 8,
    sequencedTurns: true,
  }).createInteractiveSession(
    [fighter, adapted(MECH, GameSide.Player, 'friend')],
    [adapted(MECH, GameSide.Opponent, 'foe')],
    [
      pilot(STRAFER, GameSide.Player),
      pilot('friend', GameSide.Player),
      pilot('foe', GameSide.Opponent),
    ],
  );
  for (let step = 0; session.getState().phase !== GamePhase.Movement; step++) {
    if (step > 10) throw new Error('Never reached the Movement phase');
    session.advancePhase(
      pendingInitiativeWinner(session.getSession())
        ? GameSide.Player
        : undefined,
    );
  }
  for (let step = 0; step < 5; step++) {
    const active = getActivePhaseUnitId(session.getSession());
    if (!active || active === STRAFER) break;
    session.passActivation(active);
  }
  const held = session as unknown as {
    session: IGameSession;
    d6Roller: () => number;
  };
  const { currentState, events } = held.session;
  const placed = {
    ...currentState,
    units: {
      ...currentState.units,
      [STRAFER]: change({
        ...currentState.units[STRAFER]!,
        position: { q: 0, r: 8 },
      }),
    },
  };
  stampFoldRevision(placed, events);
  held.session = { ...held.session, currentState: placed };
  held.d6Roller = () => die;
  return session;
}

const withSI = (currentSI: number) => (unit: IUnitGameState) =>
  unit.combatState?.kind === 'aero'
    ? {
        ...unit,
        combatState: {
          kind: 'aero' as const,
          state: { ...unit.combatState.state, currentSI },
        },
      }
    : unit;
const withWounds = (pilotWounds: number) => (unit: IUnitGameState) => ({
  ...unit,
  pilotWounds,
});

const now = (session: InteractiveSession) =>
  session.getSession().currentState.units[STRAFER]!;

/** Climbs three altitudes, six thrust in one hex. */
function climb(session: InteractiveSession): void {
  const { combatState } = now(session);
  if (combatState?.kind !== 'aero') throw new Error('Not an aircraft');
  session.fly(STRAFER, {
    velocity: 1,
    altitude: combatState.state.altitude + 3,
    turns: [],
  });
}

const OUT = [
  ['destroyed by its last point of structure', withSI(1), { destroyed: true }],
  ['lost with its pilot', withWounds(5), { destroyed: true }],
  [
    'flown by a pilot it knocks out',
    withWounds(4),
    { destroyed: false, pilotConscious: false },
  ],
] as const;

describe('a move that puts the aircraft out of the battle', () => {
  it.each(OUT)('ends for an aircraft %s', (_, change, outcome) => {
    const session = itsTurn(change);
    climb(session);

    expect(now(session)).toMatchObject(outcome);
    expect(phaseLockedActors(session.getSession())).toContain(STRAFER);
    expect(getActivePhaseUnitId(session.getSession())).toBeNull();
    session.advancePhase();
    expect(session.getState().phase).toBe(GamePhase.WeaponAttack);
  });

  it.each(OUT)(
    'ends for one of the computer or of a silent player, %s',
    (_, change) => {
      // The slowest unit goes on at its speed; a structure of 1 bears no more.
      const fast = (unit: IUnitGameState) => {
        const changed = change(unit);
        return changed.combatState?.kind === 'aero'
          ? {
              ...changed,
              combatState: {
                kind: 'aero' as const,
                state: { ...changed.combatState.state, currentSI: 0.5 },
              },
            }
          : changed;
      };
      const played = itsTurn(fast);
      played.runAITurn(GameSide.Player, STRAFER);
      const passed = itsTurn(fast);
      passed.passActivation(STRAFER);
      for (const session of [played, passed]) {
        const ids = session
          .getSession()
          .events.filter(({ type }) => type === GameEventType.PSRResolved);
        expect(ids.length).toBeGreaterThan(0);
        expect(phaseLockedActors(session.getSession())).toContain(STRAFER);
      }
    },
  );

  it('changes nothing for an aircraft that bears its thrust', () => {
    const session = itsTurn((unit) => unit);
    climb(session);
    expect(now(session)).toMatchObject({
      destroyed: false,
      lockState: 'locked',
    });
  });
});
