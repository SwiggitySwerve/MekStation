import type { IGameCreatedPayload, IGameSession } from '@/types/gameplay';

import { STANDALONE_HOUSE_RULES } from '@/types/gameplay/HouseRules';

import { readBattleOpening } from '../battleOpening';
import { hydrateGameSessionFromEvents } from '../gameSessionCore';

/** A new session records release 3, the standalone house rules and a seed. */
export function verify(session: IGameSession) {
  const payload = readBattleOpening(
    session.events[0].payload as IGameCreatedPayload,
  );
  expect(payload.replayFidelityVersion).toBe(3);
  expect(payload.config.houseRules).toEqual(STANDALONE_HOUSE_RULES);
  expect(payload.config.seed).toEqual(expect.any(Number));
  expect(session.config).toEqual(payload.config);
  expect(session.currentState.rangedRules).toEqual(
    STANDALONE_HOUSE_RULES.values,
  );
  expect(Object.isFrozen(payload.config.houseRules?.values)).toBe(true);
  const fresh = hydrateGameSessionFromEvents(
    session.id,
    JSON.parse(JSON.stringify(session.events)),
  );
  expect(fresh.config).toEqual(session.config);
  return payload;
}
