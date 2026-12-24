/**
 * A local battle with a catalog fighter records its control roll once, so the
 * saved log still recovers where it stops.
 */
import { recoverLocalBattleRandom } from '@/simulation/core/recoverLocalBattleRandom';
import { GameSide, PSRTrigger, type IGameEvent } from '@/types/gameplay';

import { GameEngine } from '../GameEngine';
import { adapted, pilot } from './catalogBattle';

const fighter = adapted('aerospace/Ahab AHB-443', GameSide.Player, 'fighter');
const mech = adapted(
  'battlemechs/2-star-league/standard/Firestarter FS9-H',
  GameSide.Opponent,
  'mech',
);

const isControlRoll = ({ payload }: IGameEvent): boolean =>
  (payload as { reasonCode?: unknown }).reasonCode === PSRTrigger.OutOfControl;

/** Play seeded turns until one has a control roll. */
function battleWithControlRoll() {
  for (let seed = 1; seed <= 60; seed++) {
    const session = new GameEngine({
      seed,
      mapRadius: 4,
      turnLimit: 8,
    }).createInteractiveSession(
      [{ ...fighter, position: { q: 0, r: 2 } }],
      [{ ...mech, position: { q: 0, r: -2 } }],
      [pilot('fighter', GameSide.Player), pilot('mech', GameSide.Opponent)],
    );
    for (let step = 0; step < 40 && !session.isGameOver(); step++) {
      session.runAITurn(GameSide.Player);
      session.runAITurn(GameSide.Opponent);
      session.advancePhase();
      if (session.getSession().events.some(isControlRoll))
        return session.getSession();
    }
  }
  throw new Error('No seed led to a control roll');
}

it('recovers a saved local battle after a fighter control roll', () => {
  const session = battleWithControlRoll();
  const saved = JSON.parse(JSON.stringify(session)) as typeof session;

  expect(() => recoverLocalBattleRandom(saved)).not.toThrow();
});
