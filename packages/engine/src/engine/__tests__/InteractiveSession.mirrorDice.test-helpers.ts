import type { IGameSession } from '@/types/gameplay';
import type { GameEventType } from '@/types/gameplay';

import {
  advanceHostToEndWithQueuedPsr,
  makePsrFixtureHost,
} from './InteractiveSession.psrEndFixture.test-helpers';

/** The host's End-phase snapshot, built before any spy is installed. */
export function endPhaseSnapshot(): IGameSession {
  const host = makePsrFixtureHost();
  advanceHostToEndWithQueuedPsr(host);
  return host.getSession();
}

export function count(session: IGameSession, type: GameEventType): number {
  return session.events.filter((event) => event.type === type).length;
}

/** Run `action`, returning what it threw and how often Math.random was read. */
export function observeAmbientRandom(action: () => void): {
  thrown: unknown;
  ambientReads: number;
} {
  const random = jest.spyOn(Math, 'random').mockReturnValue(0.5);
  let thrown: unknown;
  try {
    action();
  } catch (error) {
    thrown = error;
  }
  const ambientReads = random.mock.calls.length;
  random.mockRestore();
  return { thrown, ambientReads };
}
