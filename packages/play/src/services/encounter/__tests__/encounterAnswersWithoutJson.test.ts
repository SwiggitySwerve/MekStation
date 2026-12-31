/** What the player reads when a proxy or the framework answers without JSON. */
import type { IGameSession } from '@/types/gameplay';

import { NoAnswerError } from '@/utils/loadJson';

import { EncounterSessionRefused } from '../EncounterLifecycle';
import {
  completeEncounterSession,
  linkEncounterSession,
} from '../encounterLifecycleClient';
import { fetchEncounterPreview } from '../encounterRulePreview';

const session = {
  id: 'battle',
  events: [],
  config: { encounterId: 'enc' },
} as unknown as IGameSession;

/** A server that answers every request with this text and status. */
const serverSaying = (body: string, status: number) =>
  jest.fn(async () => ({
    ok: status < 400,
    status,
    json: async () => JSON.parse(body),
  })) as unknown as typeof fetch;

const failureOf = (work: Promise<unknown>) =>
  work.then(
    () => null,
    (error: Error) => error,
  );

const ACTIONS = [
  [
    'start',
    (battle: IGameSession, server: typeof fetch) =>
      linkEncounterSession(battle, {}, server),
    'The battle could not be saved',
  ],
  [
    'result',
    completeEncounterSession,
    'The result of the battle could not be saved',
  ],
] as const;

describe.each(ACTIONS)('storing the %s of a battle', (what, write, failed) => {
  const store = (body: string, status: number) =>
    failureOf(write(session, serverSaying(body, status)));

  it.each([
    [502, '<html><body>502 Bad Gateway</body></html>'],
    [500, ''],
    [404, 'Not Found'],
    [200, '<html>Sign in</html>'],
    [500, '{"success":false}'],
  ])('says what failed when %i answers %j', async (status, body) => {
    const error = await store(body, status);
    expect(error?.message).toBe(
      `${failed}. Check that MekStation is running, then try again.`,
    );
    expect(error).toBeInstanceOf(NoAnswerError);
    // It may have been stored, so it is kept for a retry.
    expect(error).not.toBeInstanceOf(EncounterSessionRefused);
  });

  it.each(['Body exceeded 16mb limit', '<html>Too Large</html>', ''])(
    'says that the record is too large when 413 answers %j',
    async (body) => {
      const error = await store(body, 413);
      expect(error?.message).toBe(
        `${failed}, because its record is too large.`,
      );
      expect(error).not.toBeInstanceOf(NoAnswerError);
      // The start was never stored. A result belongs to a battle that was.
      expect(error instanceof EncounterSessionRefused).toBe(what === 'start');
    },
  );

  it.each([408, 429])('keeps the battle when %i answers', async (status) => {
    for (const body of ['Try later', '{"success":false,"error":"Try later"}'])
      expect(await store(body, status)).not.toBeInstanceOf(
        EncounterSessionRefused,
      );
  });

  it("keeps the server's own words", async () => {
    const error = await store('{"success":false,"error":"Stale session"}', 409);
    expect(error?.message).toBe('Stale session');
    // Only a refused start is given up.
    expect(error instanceof EncounterSessionRefused).toBe(what === 'start');
  });

  it('marks the refusal of an encounter that is gone, and no other', async () => {
    const goneBy = async (errorCode: string) => {
      const error = await store(
        JSON.stringify({ success: false, error: 'No', errorCode }),
        400,
      );
      return error instanceof EncounterSessionRefused && error.encounterGone;
    };
    expect(await goneBy('NOT_FOUND')).toBe(what === 'start');
    expect(await goneBy('INVALID_STATUS')).toBe(false);
  });

  it('accepts a stored battle', async () => {
    expect(await store('{"success":true}', 200)).toBeNull();
  });
});

describe('reading the battle rules of a campaign', () => {
  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
  });
  const read = (body: string, status: number) => {
    global.fetch = serverSaying(body, status);
    return failureOf(
      fetchEncounterPreview('enc', 'camp', new AbortController().signal),
    );
  };

  it.each([
    [502, '<html>502 Bad Gateway</html>'],
    [500, ''],
    [200, '<html>Sign in</html>'],
  ])('says what failed when %i answers %j', async (status, body) => {
    expect((await read(body, status))?.message).toBe(
      'The battle rules of this campaign could not be checked. Check that MekStation is running, then try again.',
    );
  });

  it("keeps the server's reason for a refusal", async () => {
    const error = await read('{"error":"Campaign not found"}', 404);
    expect(error?.message).toBe('Campaign not found');
  });
});
