import handler, {
  consumeE2ETokenTtlOverride,
} from '@/api-routes/e2eTokenTtlRoute';

import { createMockRequest as req, mockReqRes } from './nextApiMocks';

const RUN_ID = 'token-ttl-suite-run';
const RUN_ID_HEADER = 'x-playwright-e2e-run-id';

describe('e2e token TTL route', () => {
  const savedMode = process.env.NEXT_PUBLIC_E2E_MODE;
  const savedRun = process.env.PLAYWRIGHT_E2E_RUN_ID;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_E2E_MODE = 'true';
    process.env.PLAYWRIGHT_E2E_RUN_ID = RUN_ID;
    consumeE2ETokenTtlOverride();
  });

  afterEach(() => {
    process.env.NEXT_PUBLIC_E2E_MODE = savedMode;
    process.env.PLAYWRIGHT_E2E_RUN_ID = savedRun;
    consumeE2ETokenTtlOverride();
  });

  it('answers 404 outside e2e mode even with the matching run token', async () => {
    process.env.NEXT_PUBLIC_E2E_MODE = 'false';
    const { res, result: record } = mockReqRes();

    await handler(
      req({
        method: 'POST',
        body: { ttlMs: 20_000 },
        headers: { [RUN_ID_HEADER]: RUN_ID },
      }),
      res,
    );

    expect(record.statusCode).toBe(404);
    expect(consumeE2ETokenTtlOverride()).toBeNull();
  });

  it('answers 404 for a different run token', async () => {
    const { res, result: record } = mockReqRes();

    await handler(
      req({
        method: 'POST',
        body: { ttlMs: 20_000 },
        headers: { [RUN_ID_HEADER]: 'another-run' },
      }),
      res,
    );

    expect(record.statusCode).toBe(404);
    expect(consumeE2ETokenTtlOverride()).toBeNull();
  });

  it('answers 404 to an empty token when the server has none', async () => {
    process.env.PLAYWRIGHT_E2E_RUN_ID = '';
    const { res, result: record } = mockReqRes();

    await handler(
      req({
        method: 'POST',
        body: { ttlMs: 20_000 },
        headers: { [RUN_ID_HEADER]: '' },
      }),
      res,
    );

    expect(record.statusCode).toBe(404);
    expect(consumeE2ETokenTtlOverride()).toBeNull();
  });

  it('rejects a TTL outside the bounded short-lived range', async () => {
    const { res, result: record } = mockReqRes();

    await handler(
      req({
        method: 'POST',
        body: { ttlMs: 999 },
        headers: { [RUN_ID_HEADER]: RUN_ID },
      }),
      res,
    );

    expect(record.statusCode).toBe(400);
    expect(consumeE2ETokenTtlOverride()).toBeNull();
  });

  it('arms only the next ordinary vault mint', async () => {
    const { res, result: record } = mockReqRes();

    await handler(
      req({
        method: 'POST',
        body: { ttlMs: 20_000 },
        headers: { [RUN_ID_HEADER]: RUN_ID },
      }),
      res,
    );

    expect({ status: record.statusCode, body: record.body }).toEqual({
      status: 200,
      body: { success: true, armed: true },
    });
    expect(consumeE2ETokenTtlOverride()).toBe(20_000);
    expect(consumeE2ETokenTtlOverride()).toBeNull();
  });
});
