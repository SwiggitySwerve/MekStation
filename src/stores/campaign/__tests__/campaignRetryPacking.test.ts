/** @jest-environment node */
/** A retry through real gzip: each form of each attempt is the same write. */
import { gunzipSync } from 'node:zlib';

import {
  CAMPAIGN_WRITE_DIGEST_HEADER,
  CAMPAIGN_WRITE_ID_HEADER,
  campaignWriteDigest,
} from '@/lib/campaign/persistence/campaignDelivery';

import {
  campaignWriteFor,
  putCampaignWithReceipt,
} from '../campaignWriteReceipt';

afterEach(() => jest.restoreAllMocks());

it('keeps the ID and the bytes from gzip to plain and on to the retry', async () => {
  const seen: { form: string; id: string | null; text: string }[] = [];
  const digests: (string | null)[] = [];
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (_, init) => {
    const headers = new Headers(init?.headers);
    const id = headers.get(CAMPAIGN_WRITE_ID_HEADER);
    if (init?.method !== 'PUT') {
      digests.push(headers.get(CAMPAIGN_WRITE_DIGEST_HEADER));
      throw new TypeError('lost');
    }
    const packed = headers.get('Content-Encoding') === 'gzip';
    const { body } = init;
    seen.push({
      form: packed ? 'gzip' : 'plain',
      id,
      text: packed
        ? gunzipSync(Buffer.from(body as ArrayBuffer)).toString()
        : String(body),
    });
    if (packed) return new Response(null, { status: 400 });
    throw new TypeError('lost');
  });
  const command = {};
  const attempt = (savedAt: string) => {
    const { id, json } = campaignWriteFor(command, savedAt, ['host'], (at) =>
      JSON.stringify({ savedAt: at, name: 'Café 龍' }),
    );
    return putCampaignWithReceipt('/api/campaigns/c1', {}, json, {
      id,
      campaignId: 'c1',
      rootForceId: 'root',
      instanceId: null,
      baseVersion: 0,
      readResponse: async (response) => response.status,
      unanswered: (error) => {
        throw error;
      },
    });
  };
  await expect(attempt('first')).rejects.toThrow('lost');
  await expect(attempt('second')).rejects.toThrow('lost');
  expect(seen.map(({ form }) => form)).toEqual([
    'gzip',
    'plain',
    'gzip',
    'plain',
  ]);
  for (const { id, text } of seen)
    expect({ id, text }).toEqual({ id: seen[0].id, text: seen[0].text });
  expect(JSON.parse(seen[0].text)).toMatchObject({ savedAt: 'first' });
  expect(digests).toEqual(Array(2).fill(campaignWriteDigest(seen[0].text)));
});
