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

const opensBatch = ({ payload }: IGameEvent): boolean =>
  'localBatchSize' in payload;

/** Play seeded turns until `found` holds for the log. */
function battleWhere(found: (events: readonly IGameEvent[]) => boolean) {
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
      if (found(session.getSession().events)) return session.getSession();
    }
  }
  throw new Error('No seed led to a control roll');
}

it('recovers a saved local battle after a fighter control roll', () => {
  const session = battleWhere((events) => events.some(isControlRoll));
  const saved = JSON.parse(JSON.stringify(session)) as typeof session;

  expect(() => recoverLocalBattleRandom(saved)).not.toThrow();
});

/**
 * The battle as it was saved before 24 December 2026: a control roll that
 * opened its batch kept its own dice, so the batch had no stamp and its dice
 * went into the next one.
 */
function savedBeforeControlRollsWereStamped() {
  const session = battleWhere((events) => {
    const opened = events.findIndex((e) => isControlRoll(e) && opensBatch(e));
    return opened >= 0 && events.slice(opened + 1).some(opensBatch);
  });
  const events: IGameEvent[] = JSON.parse(JSON.stringify(session.events));
  const opened = events.findIndex((e) => isControlRoll(e) && opensBatch(e));
  const next = events.findIndex((e, i) => i > opened && opensBatch(e));
  const {
    aiDraws: _ai,
    diceDraws: _dice,
    localBatchSize: _size,
    ...check
  } = events[opened]!.payload as unknown as Record<string, unknown>;
  const later = events[next]!.payload as unknown as { rolls?: number[] };
  const rolls = [...(check.rolls as number[]), ...(later.rolls ?? [])];
  events[opened] = { ...events[opened]!, payload: check as never };
  events[next] = { ...events[next]!, payload: { ...later, rolls } as never };
  return { session, opened, saved: { ...session, events } };
}

it('recovers an old log whose control roll kept its batch unstamped', () => {
  const { session, saved } = savedBeforeControlRollsWereStamped();
  const { aiDraws, diceDraws } = recoverLocalBattleRandom(saved);

  expect({ aiDraws, diceDraws }).toEqual({
    aiDraws: recoverLocalBattleRandom(session).aiDraws,
    diceDraws: recoverLocalBattleRandom(session).diceDraws,
  });
});

it('still refuses such a log when it stops before the dice are recorded', () => {
  const { opened, saved } = savedBeforeControlRollsWereStamped();
  const cut = { ...saved, events: saved.events.slice(0, opened + 1) };

  expect(() => recoverLocalBattleRandom(cut)).toThrow('Missing local batch');
});

it('still refuses such a log when the kept dice are not the recorded ones', () => {
  const { opened, saved } = savedBeforeControlRollsWereStamped();
  const events = saved.events.map((event, index) => {
    if (index !== opened) return event;
    const payload = event.payload as unknown as { rolls: number[] };
    const rolls = payload.rolls.map((die) => (die % 6) + 1);
    return { ...event, payload: { ...payload, rolls } as never };
  });

  expect(() => recoverLocalBattleRandom({ ...saved, events })).toThrow(
    'Kept dice disagree with the next local batch',
  );
});
