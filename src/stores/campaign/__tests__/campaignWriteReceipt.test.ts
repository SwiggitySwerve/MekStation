/** @jest-environment node */
import { gunzipSync } from 'node:zlib';

import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import * as delivery from '@/lib/campaign/persistence/campaignDelivery';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { lifecycleRulesRequestHeaders } from '@/lib/campaign/persistence/lifecycleReaderGate';
import { isValidUUID } from '@/utils/uuid';

import { noteCampaignChangesSupport } from '../campaignChanges';
import { replaceWaitingSave } from '../campaignSaveRequest';
import {
  campaignWriteFor,
  checkPendingCampaignWrite,
  putCampaignWithReceipt,
  settleCampaignWrites,
} from '../campaignWriteReceipt';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));
jest.mock('@/lib/campaign/persistence/campaignDelivery', () => {
  const real = jest.requireActual<typeof delivery>(
    '@/lib/campaign/persistence/campaignDelivery',
  );
  return { ...real, campaignWriteDigest: jest.fn(real.campaignWriteDigest) };
});

const {
  CAMPAIGN_WRITE_ID_HEADER: ID,
  CAMPAIGN_WRITE_VERSION_HEADER: VERSION,
  CAMPAIGN_WRITE_DIGEST_HEADER: DIGEST,
  CAMPAIGN_CHANGES_HEADER: SUPPORT,
} = delivery;
const url = '/api/campaigns/c1';
const headers = {
  'Content-Type': 'application/json',
  ...lifecycleRulesRequestHeaders(),
  Authorization: 'Bearer host',
};
const source = { campaignId: 'c1', instanceId: 'host' };
const record = buildSerializedCampaign(
  { ...buildPopulatedCampaign(), id: source.campaignId, name: 'Café 龍' },
  'device',
  4,
  undefined,
  { instanceId: source.instanceId },
);
const { body } = record;
const json = JSON.stringify({
  envelope: record,
  baseVersion: 3,
  foldSequence: 18,
  pilotRecords: [{ pilotId: 'p1', xp: 2 }],
});
const compression = globalThis.CompressionStream;
const sent = () => jest.mocked(globalThis.fetch).mock.calls;
const putId = (n = 0) => new Headers(sent()[n][1]?.headers).get(ID)!;
const notice = () => checkPendingCampaignWrite('c1', 'host', 4);
const tick = (ms = 0) => jest.advanceTimersByTimeAsync(ms);
function capability(on: boolean) {
  noteCampaignChangesSupport(source, {
    headers: new Headers(on ? { [SUPPORT]: '1' } : {}),
  });
}

function save(
  baseVersion = 3,
  readResponse = async (response: Response) => response.json(),
) {
  const submission =
    baseVersion === 3
      ? json
      : JSON.stringify({
          envelope: { ...record, version: baseVersion + 1 },
          baseVersion,
        });
  return putCampaignWithReceipt(url, headers, submission, {
    ...source,
    rootForceId: body.rootForceId,
    instanceId: baseVersion ? source.instanceId : null,
    baseVersion,
    readResponse,
    unanswered: (error) => {
      throw error;
    },
  });
}

function proof(row: unknown = record, extra: Record<string, string> = {}) {
  return Response.json(row, {
    headers: { [SUPPORT]: '1', [ID]: putId(), [VERSION]: '4', ...extra },
  });
}

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
  Reflect.deleteProperty(globalThis, 'CompressionStream');
  jest.spyOn(globalThis, 'fetch');
  capability(true);
});
afterEach(() => {
  capability(false);
  globalThis.CompressionStream = compression;
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it('keeps a trade pending when the settlement body ignores the deadline', async () => {
  const command = {};
  const { id } = campaignWriteFor(command, record.savedAt, [], () => json);
  const timeout = new AbortController();
  jest.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(timeout.signal);
  const answer = Promise.withResolvers<unknown>();
  const reading = Promise.withResolvers<void>();
  jest.mocked(fetch).mockResolvedValueOnce({
    ok: true,
    json: () => {
      reading.resolve();
      return answer.promise;
    },
  } as Response);
  const settled = settleCampaignWrites(
    { ...source, rootForceId: body.rootForceId },
    command,
    headers,
  );
  await reading.promise;
  timeout.abort();
  await tick();
  // A late refusal must not undo the trade once its status is unknown.
  answer.resolve({ outcome: 'spent', spend: [id] });
  await expect(settled).resolves.toBeUndefined();
});

it('sends a fresh id for each ordinary save and skips digest work on the fast path', async () => {
  const digest = jest.mocked(delivery.campaignWriteDigest).mockClear();
  jest.mocked(fetch).mockImplementation(async () => Response.json(record));
  expect(await save()).toEqual({ kind: 'answer', answer: record });
  await save();
  notice();
  await tick(60_000);
  expect(sent()).toHaveLength(2);
  expect(isValidUUID(putId())).toBe(true);
  expect(putId(1)).not.toBe(putId());
  expect(digest).not.toHaveBeenCalled();
});

it('coalesces notices, proves the exact packed request, and returns the later head separately', async () => {
  globalThis.CompressionStream = compression;
  const put = Promise.withResolvers<Response>();
  const get = Promise.withResolvers<Response>();
  const started = Promise.withResolvers<void>();
  jest
    .mocked(fetch)
    .mockImplementationOnce(() => {
      started.resolve();
      return put.promise;
    })
    .mockReturnValueOnce(get.promise);
  const read = jest.fn(async (response: Response) => response.json());
  const saving = save(3, read);
  await started.promise;
  expect(
    gunzipSync(Buffer.from(sent()[0][1]?.body as ArrayBuffer)).toString(),
  ).toBe(json);
  checkPendingCampaignWrite('other', 'host', 4);
  checkPendingCampaignWrite('c1', 'other', 4);
  checkPendingCampaignWrite('c1', 'host', 3);
  expect(sent()).toHaveLength(1);
  notice();
  notice();
  expect(sent()).toHaveLength(2);
  const [path, init] = sent()[1];
  expect(path).toBe(url);
  expect(init?.cache).toBe('no-store');
  expect(init?.body).toBeUndefined();
  expect(init?.method ?? 'GET').toBe('GET');
  const readHeaders = new Headers(init?.headers);
  expect(readHeaders.get(ID)).toBe(putId());
  expect(readHeaders.get(DIGEST)).toBe(delivery.campaignWriteDigest(json));
  expect(readHeaders.has('Content-Encoding')).toBe(false);
  for (const [name, value] of Object.entries({
    ...lifecycleRulesRequestHeaders(),
    Authorization: headers.Authorization,
  }))
    expect(readHeaders.get(name)).toBe(value);
  const later = { ...record, version: 7 };
  get.resolve(proof(later));
  expect(await saving).toEqual({
    kind: 'receipt',
    writeVersion: 4,
    record: later,
    response: expect.any(Response),
  });
  put.resolve(new Response(null, { status: 400 }));
  await tick(60_000);
  expect(read).not.toHaveBeenCalled();
  expect(sent()).toHaveLength(2);
});

it.each(['stalled', 'lost', 'truncated'])(
  'recovers a %s answer including the PUT response body',
  async (how) => {
    const bodyRead = Promise.withResolvers<unknown>();
    jest
      .mocked(fetch)
      .mockImplementationOnce(async () => {
        if (how === 'lost') throw new TypeError('lost answer');
        const answer = Response.json(record);
        jest
          .spyOn(answer, 'json')
          .mockImplementation(() =>
            how === 'truncated'
              ? Promise.reject(new SyntaxError('cut'))
              : bodyRead.promise,
          );
        return answer;
      })
      .mockImplementationOnce(async () => proof());
    const saving = save();
    await tick(how === 'stalled' ? 3000 : 0);
    expect(sent()).toHaveLength(2);
    expect(await saving).toEqual({
      kind: 'receipt',
      record,
      writeVersion: 4,
      response: expect.any(Response),
    });
    if (how === 'stalled') bodyRead.reject(new Error('late'));
    await tick(60_000);
    expect(sent()).toHaveLength(2);
  },
);

it('can prove a first save with no known instance or advertised support', async () => {
  capability(false);
  jest
    .mocked(fetch)
    .mockRejectedValueOnce(new TypeError('lost'))
    .mockImplementationOnce(async () =>
      proof({ ...record, version: 1 }, { [VERSION]: '1' }),
    );
  expect(await save(0)).toMatchObject({ kind: 'receipt', writeVersion: 1 });
  expect(sent()).toHaveLength(2);
});

it.each([
  ['other id', record, { [ID]: 'other' }],
  ['earlier write', record, { [VERSION]: '3' }],
  ['later write', { ...record, version: 5 }, { [VERSION]: '5' }],
  ['partial number', record, { [VERSION]: '4x' }],
  ['missing permission', record, { [SUPPORT]: '' }],
  ['other campaign', { ...record, campaignId: 'other' }, {}],
  ['other body', { ...record, body: { ...body, id: 'other' } }, {}],
  [
    'replacement campaign',
    { ...record, body: { ...body, rootForceId: 'another' } },
    {},
  ],
  ['other source', { ...record, instanceId: 'foreign' }, {}],
  ['replica', { ...record, authority: { role: 'replica' } }, {}],
  ['unreadable campaign', { ...record, body: { ...body, finances: null } }, {}],
  ['old head', { ...record, version: 3 }, {}],
  ['fractional head', { ...record, version: 4.5 }, {}],
  ['no row', null, {}],
] as const)('rejects receipt evidence with %s', async (_what, row, extra) => {
  const put = Promise.withResolvers<Response>();
  jest
    .mocked(fetch)
    .mockReturnValueOnce(put.promise)
    .mockImplementationOnce(async () => proof(row, extra));
  const saving = save();
  notice();
  await tick();
  expect(sent()).toHaveLength(2);
  put.resolve(Response.json({ refused: true }, { status: 403 }));
  expect(await saving).toEqual({ kind: 'answer', answer: { refused: true } });
});

it('does not claim a receipt for packing replaced by a different page-close request', async () => {
  globalThis.CompressionStream = compression;
  const flush = Promise.withResolvers<Response>();
  const read = jest.fn(async (response: Response) => response.json());
  const saving = save(3, read);
  replaceWaitingSave(url, flush.promise);
  notice();
  await tick(4000);
  expect(fetch).not.toHaveBeenCalled();
  flush.resolve(Response.json({ newer: true }));
  expect(await saving).toEqual({ kind: 'answer', answer: { newer: true } });
  expect(read).toHaveBeenCalledWith(expect.any(Response), undefined);
});

it('does not probe a definitive refusal or a lost reply on a known old server', async () => {
  jest
    .mocked(fetch)
    .mockResolvedValueOnce(Response.json('refused', { status: 403 }))
    .mockRejectedValueOnce(new TypeError('lost'));
  expect(await save()).toEqual({ kind: 'answer', answer: 'refused' });
  capability(false);
  await expect(save()).rejects.toThrow('lost');
  notice();
  await tick(60_000);
  expect(sent()).toHaveLength(2);
});

it.each([401, 403, 422, 426, 200])(
  'stops checking after a denied or unsupported read (%i) while the PUT can still settle',
  async (status) => {
    const put = Promise.withResolvers<Response>();
    jest
      .mocked(fetch)
      .mockReturnValueOnce(put.promise)
      .mockImplementation(async () => Response.json(record, { status }));
    const saving = save();
    notice();
    await tick(12_000);
    notice();
    put.resolve(Response.json(record));
    expect(await saving).toEqual({ kind: 'answer', answer: record });
    expect(sent()).toHaveLength(2);
  },
);

it('rechecks a missing first save while the server may still be creating it', async () => {
  const put = Promise.withResolvers<Response>();
  jest
    .mocked(fetch)
    .mockReturnValueOnce(put.promise)
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockImplementationOnce(async () =>
      proof({ ...record, version: 1 }, { [VERSION]: '1' }),
    );
  const saving = save(0);
  await tick(8000);
  expect(sent()).toHaveLength(3);
  expect(await saving).toMatchObject({ kind: 'receipt', writeVersion: 1 });
});

it('bounds a stalled proof read and tries a new one without another PUT', async () => {
  const stuck = Promise.withResolvers<Response>();
  const first = Promise.withResolvers<Response>();
  jest
    .mocked(fetch)
    .mockReturnValueOnce(stuck.promise)
    .mockReturnValueOnce(first.promise)
    .mockImplementationOnce(async () => proof());
  const saving = save();
  notice();
  await tick(5001);
  expect(sent()).toHaveLength(2);
  expect(sent()[1][1]?.signal?.aborted).toBe(true);
  notice();
  expect(await saving).toMatchObject({ kind: 'receipt' });
  expect(sent()).toHaveLength(3);
  expect(sent().filter(([, init]) => init?.method === 'PUT')).toHaveLength(1);
});

it('keeps a legacy save alive for 30 seconds without probing and bounds a hung upload', async () => {
  capability(false);
  jest.mocked(fetch).mockImplementation(() => new Promise(() => undefined));
  const saving = save().catch((error: unknown) => error);
  await tick(30_000);
  expect(sent()).toHaveLength(1);
  expect(sent()[0][1]?.signal?.aborted).toBe(false);
  await tick(30_000);
  expect(sent()[0][1]?.signal?.aborted).toBe(true);
  expect(await saving).toBeInstanceOf(Error);
  expect(sent()).toHaveLength(1);
});

it('checks a stalled body when the PUT headers first advertise receipt support', async () => {
  capability(false);
  jest
    .mocked(fetch)
    .mockResolvedValueOnce(
      Response.json(record, { headers: { [SUPPORT]: '1' } }),
    )
    .mockImplementationOnce(async () => proof());
  const saving = save(3, () => new Promise(() => undefined));
  await tick(3000);
  expect(sent()).toHaveLength(2);
  expect(await saving).toMatchObject({ kind: 'receipt', writeVersion: 4 });
});

it('returns an unanswered error when neither server request ever answers', async () => {
  jest.mocked(fetch).mockImplementation(() => new Promise(() => undefined));
  const saving = save().catch((error: unknown) => error);
  await tick(60_000);
  expect(sent().length).toBeGreaterThan(1);
  expect(await saving).toBeInstanceOf(Error);
  const count = sent().length;
  notice();
  await tick(60_000);
  expect(sent()).toHaveLength(count);
});

it('checks a newer notice received during the first read even if the PUT is lost', async () => {
  const put = Promise.withResolvers<Response>();
  const stale = Promise.withResolvers<Response>();
  jest
    .mocked(fetch)
    .mockReturnValueOnce(put.promise)
    .mockReturnValueOnce(stale.promise)
    .mockImplementationOnce(async () => proof({ ...record, version: 7 }));
  const saving = save().catch((error: unknown) => error);
  notice();
  checkPendingCampaignWrite('c1', 'host', 7);
  put.reject(new TypeError('lost answer'));
  await tick();
  expect(sent()).toHaveLength(2);
  stale.resolve(proof());
  expect(await saving).toMatchObject({
    kind: 'receipt',
    writeVersion: 4,
    record: { version: 7 },
  });
  expect(sent()).toHaveLength(3);
});

it('does not repeat a lost save when an authorized proof read also fails', async () => {
  jest
    .mocked(fetch)
    .mockRejectedValueOnce(new TypeError('lost answer'))
    .mockRejectedValueOnce(new Error('offline'));
  await expect(save()).rejects.toThrow('lost answer');
  notice();
  await tick(60_000);
  expect(sent().map(([, init]) => init?.method ?? 'GET')).toEqual([
    'PUT',
    'GET',
  ]);
});

it('cancels the proof read when the actual PUT answer arrives first', async () => {
  const put = Promise.withResolvers<Response>();
  const get = Promise.withResolvers<Response>();
  jest
    .mocked(fetch)
    .mockReturnValueOnce(put.promise)
    .mockReturnValueOnce(get.promise);
  const saving = save();
  notice();
  put.resolve(Response.json(record));
  expect(await saving).toEqual({ kind: 'answer', answer: record });
  expect(sent()[1][1]?.signal?.aborted).toBe(true);
  get.resolve(proof());
  await tick(60_000);
  expect(sent()).toHaveLength(2);
});

it('reuses the write id when an older server needs the same request uncompressed', async () => {
  globalThis.CompressionStream = compression;
  jest
    .mocked(fetch)
    .mockResolvedValueOnce(new Response(null, { status: 400 }))
    .mockResolvedValueOnce(Response.json(record));
  const read = jest.fn(async (response: Response) => response.json());
  expect(await save(3, read)).toEqual({ kind: 'answer', answer: record });
  expect(sent()).toHaveLength(2);
  expect(putId(1)).toBe(putId());
  expect(read).toHaveBeenCalledWith(expect.any(Response), putId());
  expect(sent()[1][1]?.body).toBe(json);
});
