import {
  ASK_AGAIN_AFTER_MS,
  loadJson,
  refusalText,
  sendRequest,
  untilAnswered,
} from '@/utils/loadJson';

const FAILED = 'The pilots could not be loaded';
const SENTENCE =
  'The pilots could not be loaded. Check that MekStation is running, then try again.';

/** An answer with this status whose body is `body`, or is not JSON. */
function answer(status: number, body?: unknown): Response {
  return {
    ok: status < 400,
    status,
    statusText: 'Internal Server Error',
    json: () =>
      body === undefined
        ? Promise.reject(new SyntaxError('Unexpected token <'))
        : Promise.resolve(body),
  } as Response;
}

describe('loadJson', () => {
  const original = global.fetch;
  afterEach(() => {
    global.fetch = original;
  });

  it('gives the answer', async () => {
    global.fetch = jest.fn().mockResolvedValue(answer(200, { pilots: [] }));
    await expect(loadJson(FAILED, '/api/pilots')).resolves.toEqual({
      pilots: [],
    });
  });

  it.each([
    ['no connection', () => Promise.reject(new TypeError('Failed to fetch'))],
    [
      'a timeout',
      () =>
        Promise.reject(new DOMException('signal timed out', 'TimeoutError')),
    ],
    ['a crash', () => Promise.resolve(answer(500))],
    [
      'a crash with an exception text',
      () => Promise.resolve(answer(500, { error: 'SQLITE_CORRUPT' })),
    ],
    ['an unreadable answer', () => Promise.resolve(answer(200))],
  ])('says what failed and what to do after %s', async (_, respond) => {
    global.fetch = jest.fn(respond);
    await expect(loadJson(FAILED, '/api/pilots')).rejects.toThrow(
      new Error(SENTENCE),
    );
  });
});

describe('sendRequest', () => {
  const original = global.fetch;
  afterEach(() => {
    global.fetch = original;
  });

  it('leaves a refused answer to the caller', async () => {
    const missing = answer(404);
    global.fetch = jest.fn().mockResolvedValue(missing);
    await expect(sendRequest(FAILED, '/api/pilots')).resolves.toBe(missing);
  });

  it('says what failed and what to do without a connection', async () => {
    global.fetch = jest
      .fn()
      .mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(sendRequest(FAILED, '/api/pilots')).rejects.toThrow(
      new Error(SENTENCE),
    );
  });
});

describe('untilAnswered', () => {
  const original = global.fetch;
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    global.fetch = original;
    jest.useRealTimers();
  });
  const cut = () => Promise.reject(new TypeError('Failed to fetch'));
  const cutMidway = () =>
    Promise.resolve({
      ...answer(200),
      json: () => Promise.reject(new TypeError('network error')),
    });

  it('asks again until there is a whole answer', async () => {
    global.fetch = jest
      .fn()
      .mockImplementationOnce(cut)
      .mockImplementationOnce(cutMidway)
      .mockResolvedValue(answer(200, { pilots: [] }));
    const sentences: string[] = [];
    const asked = untilAnswered(
      () => loadJson(FAILED, '/api/pilots'),
      (sentence) => sentences.push(sentence),
    );
    await jest.advanceTimersByTimeAsync(2 * ASK_AGAIN_AFTER_MS);
    await expect(asked).resolves.toEqual({ pilots: [] });
    expect(sentences).toEqual(
      Array(2).fill(
        'The pilots could not be loaded. Check that MekStation is running. Trying again…',
      ),
    );
  });

  it.each([
    ['a refusal', answer(404, { error: 'Pilot not found' }), 'Pilot not found'],
    ['a crash', answer(500), SENTENCE],
    ['an answer that is not JSON', answer(200), SENTENCE],
  ])('does not ask again after %s', async (_, given, message) => {
    global.fetch = jest.fn().mockResolvedValue(given);
    const noAnswer = jest.fn();
    await expect(
      untilAnswered(() => loadJson(FAILED, '/api/pilots'), noAnswer),
    ).rejects.toThrow(new Error(message));
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(noAnswer).not.toHaveBeenCalled();
  });

  it('stops asking once the page is gone', async () => {
    global.fetch = jest.fn(cut);
    const page = new AbortController();
    const asked = untilAnswered(
      () => loadJson(FAILED, '/api/pilots'),
      () => page.abort(),
      page.signal,
    );
    const stopped = expect(asked).rejects.toThrow();
    await jest.advanceTimersByTimeAsync(5 * ASK_AGAIN_AFTER_MS);
    await stopped;
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
});

describe('refusalText', () => {
  it.each([403, 503])(
    "gives the server's own reason for a refusal (%i)",
    async (status) => {
      const refusal = answer(status, { error: 'The lobby is full.' });
      expect(await refusalText(refusal, FAILED)).toBe('The lobby is full.');
    },
  );

  it('gives the sentence when a refusal has no reason', async () => {
    expect(await refusalText(answer(404), FAILED)).toBe(SENTENCE);
  });
});
