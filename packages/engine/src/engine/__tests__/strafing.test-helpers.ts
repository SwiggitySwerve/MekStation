/** A fighter over a ground battle, for the rules and the screens of strafing and bombing. */
import type { IBombLoad, IGameSession, IHexCoordinate } from '@/types/gameplay';

import { GamePhase, GameSide } from '@/types/gameplay';
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';

import type { InteractiveSession } from '../InteractiveSession';

import { GameEngine } from '../GameEngine';
import { adapted, pilot } from './catalogBattle';

const MECH = 'battlemechs/2-star-league/standard/Atlas AS7-D';
export const STRAFER = 'fighter';
export const fighter = adapted(
  'aerospace/Stuka STU-K5',
  GameSide.Player,
  STRAFER,
);

/** Stand the units where the test wants them; deployment picks its own hexes. */
export function place(
  session: InteractiveSession,
  places: Readonly<Record<string, IHexCoordinate>>,
): void {
  const held = session as unknown as { session: IGameSession };
  const { currentState, events } = held.session;
  const placed = {
    ...currentState,
    units: Object.fromEntries(
      Object.entries(currentState.units).map(([id, unit]) => [
        id,
        { ...unit, position: places[id] ?? unit.position },
      ]),
    ),
  };
  stampFoldRevision(placed, events);
  held.session = { ...held.session, currentState: placed };
}

/** The weapon phase after the fighter flew north at `altitude`. */
export function overflown(
  altitude: number,
  places: Readonly<Record<'foe' | 'friend' | 'far', IHexCoordinate>> = {
    foe: { q: 0, r: 0 },
    friend: { q: 0, r: -2 },
    far: { q: 0, r: -7 },
  },
  extras: {
    readonly bombs?: IBombLoad;
    /** Another unit in place of the foe's 'Mech. */
    readonly foe?: string;
    /** A spheroid in place of the fighter; it drifts eight hexes north. */
    readonly flier?: string;
    readonly flyByComputer?: boolean;
  } = {},
): InteractiveSession {
  const session = new GameEngine({
    seed: 5,
    mapRadius: 8,
    turnLimit: 8,
  }).createInteractiveSession(
    [
      extras.flier ? adapted(extras.flier, GameSide.Player, STRAFER) : fighter,
      adapted(MECH, GameSide.Player, 'friend'),
    ],
    [
      adapted(extras.foe ?? MECH, GameSide.Opponent, 'foe'),
      adapted(MECH, GameSide.Opponent, 'far'),
    ],
    [
      pilot('fighter', GameSide.Player),
      pilot('friend', GameSide.Player),
      pilot('foe', GameSide.Opponent),
      pilot('far', GameSide.Opponent),
    ],
  );
  const reach = (phase: GamePhase) => {
    for (let step = 0; session.getState().phase !== phase; step++) {
      if (step > 10) throw new Error(`Never reached ${phase}`);
      session.advancePhase();
    }
  };
  reach(GamePhase.Movement);
  place(session, { fighter: { q: 0, r: 8 }, ...places });
  if (extras.flyByComputer) session.runAITurn(GameSide.Player);
  else
    session.fly('fighter', {
      velocity: extras.flier ? 0 : 1,
      altitude,
      turns: [],
      ...(extras.flier ? { hexes: 8 } : {}),
      ...(extras.bombs ? { bombs: extras.bombs } : {}),
    });
  reach(GamePhase.WeaponAttack);
  return session;
}
