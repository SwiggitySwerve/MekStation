/**
 * @jest-environment node
 *
 * One save, sent once: gzipped where the browser can, plain where it cannot,
 * and plain at once when the page closes while it is being packed. Node has the
 * browser's CompressionStream, Blob and Response; jsdom does not.
 */
import { gunzipSync } from 'node:zlib';

import { putCampaignSave, sendWaitingSavesNow } from '../campaignSaveRequest';

const URL = '/api/campaigns/c1';
const HEADERS = { 'Content-Type': 'application/json', 'X-Rules': '1' };
const JSON_TEXT = JSON.stringify({ name: 'Über-Lanze 龍', baseVersion: 3 });
const answer = { status: 200 } as Response;

describe('putCampaignSave', () => {
  let fetchMock: jest.SpyInstance;
  const sent = (index = 0): RequestInit => fetchMock.mock.calls[index][1];

  beforeEach(() => {
    fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue(answer);
  });
  afterEach(() => jest.restoreAllMocks());

  it('sends the same text gzipped, with its label', async () => {
    expect(await putCampaignSave(URL, HEADERS, JSON_TEXT)).toBe(answer);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(URL);
    expect(sent()).toMatchObject({
      method: 'PUT',
      headers: { ...HEADERS, 'Content-Encoding': 'gzip' },
    });
    const bytes = Buffer.from(sent().body as ArrayBuffer);
    expect(gunzipSync(bytes).toString('utf8')).toBe(JSON_TEXT);
  });

  it('sends plain JSON at once without CompressionStream', async () => {
    const original = globalThis.CompressionStream;
    Reflect.deleteProperty(globalThis, 'CompressionStream');
    try {
      const saving = putCampaignSave(URL, HEADERS, JSON_TEXT);
      expect(sent()).toEqual({
        method: 'PUT',
        headers: HEADERS,
        body: JSON_TEXT,
      });
      await saving;
    } finally {
      globalThis.CompressionStream = original;
    }
  });

  it('sends plain JSON when packing fails', async () => {
    jest.spyOn(globalThis, 'CompressionStream').mockImplementation(() => {
      const failed = new TransformStream({
        start: (controller) => controller.error(new Error('no memory')),
      });
      return failed as unknown as CompressionStream;
    });
    expect(await putCampaignSave(URL, HEADERS, JSON_TEXT)).toBe(answer);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sent()).toEqual({
      method: 'PUT',
      headers: HEADERS,
      body: JSON_TEXT,
    });
  });

  it('sends a save still being packed plain, once, within the page close', async () => {
    const saving = putCampaignSave(URL, HEADERS, JSON_TEXT);
    expect(fetchMock).not.toHaveBeenCalled();

    sendWaitingSavesNow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sent().body).toBe(JSON_TEXT);
    expect(sent().headers).toEqual(HEADERS);

    expect(await saving).toBe(answer);
    // Packing the other save takes as long, so this one has finished too.
    await putCampaignSave(URL, HEADERS, JSON_TEXT);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    sendWaitingSavesNow();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('sends the save again plain to a server that cannot unpack it', async () => {
    fetchMock.mockResolvedValueOnce({ status: 400 } as Response);
    expect(await putCampaignSave(URL, HEADERS, JSON_TEXT)).toBe(answer);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sent(1)).toEqual({
      method: 'PUT',
      headers: HEADERS,
      body: JSON_TEXT,
    });
  });

  it.each([409, 413, 500])('sends a save answered %i once', async (status) => {
    const refusal = { status } as Response;
    fetchMock.mockResolvedValue(refusal);
    expect(await putCampaignSave(URL, HEADERS, JSON_TEXT)).toBe(refusal);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('passes on a failed request', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(putCampaignSave(URL, HEADERS, JSON_TEXT)).rejects.toThrow(
      'Failed to fetch',
    );
  });
});
