/**
 * A control, MASC or supercharger roll is recorded once, by the capture on the
 * first event of its batch. Logs saved when those events also kept their own
 * copy still recover.
 */
import type { IGameEvent, IGameSession } from '@/types/gameplay';

import { GameEventType, PSRTrigger } from '@/types/gameplay';

import { recoverBattleDice } from '../recoverBattleDice';
import { SeededD6Roller } from '../SeededD6Roller';
import { SeededRandom } from '../SeededRandom';

const SEED = 7;
const roller = new SeededD6Roller(new SeededRandom(SEED));
const dice = [roller.rollD6(), roller.rollD6(), roller.rollD6()];

const event = (type: GameEventType, payload: object): IGameEvent =>
  ({ type, payload }) as unknown as IGameEvent;

const check = (reasonCode: PSRTrigger, rolls: readonly number[]) =>
  event(GameEventType.PSRResolved, { reasonCode, rolls });

const session = (...batch: IGameEvent[]): IGameSession =>
  ({
    config: { houseRules: {}, seed: SEED },
    events: [
      event(GameEventType.GameCreated, {}),
      event(GameEventType.GameStarted, {}),
      ...batch,
    ],
  }) as unknown as IGameSession;

const commands = [{ through: 3 }];

it.each([
  PSRTrigger.OutOfControl,
  PSRTrigger.MASCFailure,
  PSRTrigger.SuperchargerFailure,
])('reads the dice of a %s roll once', (reasonCode) => {
  const recorded = session(
    event(GameEventType.PhaseChanged, { rolls: dice.slice(0, 2) }),
    check(reasonCode, dice.slice(0, 2)),
  );
  expect(recoverBattleDice(recorded, commands).drawCount()).toBe(2);
});

it('reads the capture a control roll carries as the first of its batch', () => {
  const recorded = session(
    check(PSRTrigger.OutOfControl, dice),
    event(GameEventType.GameEnded, {}),
  );
  expect(recoverBattleDice(recorded, commands).drawCount()).toBe(3);
});

it('still refuses dice the seed did not deal', () => {
  const other = dice.map((die) => (die % 6) + 1);
  const recorded = session(
    check(PSRTrigger.OutOfControl, other),
    event(GameEventType.GameEnded, {}),
  );
  expect(() => recoverBattleDice(recorded, commands)).toThrow(
    'Recorded dice disagree with the opening seed',
  );
});
