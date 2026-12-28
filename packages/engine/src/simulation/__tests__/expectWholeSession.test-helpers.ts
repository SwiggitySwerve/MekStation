import type { IGameSession } from '@/types/gameplay';

/** The session's identity, setup, roster, log and state are all present. */
export function expectWholeSession(session: IGameSession): void {
  expect(session).toMatchObject({
    id: expect.any(String),
    createdAt: expect.any(String),
    config: expect.any(Object),
    units: expect.any(Array),
    events: expect.any(Array),
    currentState: expect.any(Object),
  });
}
