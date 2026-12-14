/** @spec openspec/specs/campaign-authority/spec.md */
import type { SoloEnrollment } from '@/types/campaign/SoloEnrollment';

import {
  getSoloScreen,
  createSoloWorkspace,
  sendSoloCommand,
} from '../soloClient';
const respond = (json: unknown, status = 200) => ({
  ok: status === 200,
  status,
  json: async () => json,
});
const campaignId = 'local:company';
const path = '/api/campaigns/local%3Acompany/solo';
const input = { name: 'Steel Rain' } as SoloEnrollment;
const request = jest.fn();
const originalFetch = globalThis.fetch;
beforeEach(() => {
  globalThis.fetch = request.mockReset();
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});
it('waits for an owner cookie before submitting the wizard, using no script-readable secret', async () => {
  let accept: () => void = () => {};
  request
    .mockReturnValueOnce(
      new Promise((resolve) => {
        accept = () => resolve(respond({ campaignId }));
      }),
    )
    .mockResolvedValueOnce(respond({ campaignId }));
  const pending = createSoloWorkspace(campaignId, input);
  expect(request).toHaveBeenCalledTimes(1);
  accept();
  await pending;
  expect(request.mock.calls).toEqual(
    [{ kind: 'Begin' }, { kind: 'Create', enrollment: input }].map((body) => [
      path,
      expect.objectContaining({
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        body: JSON.stringify(body),
        headers: { 'Content-Type': 'application/json' },
      }),
    ]),
  );
});
it('does not create the campaign after a refusal or a preflight response for another id', async () => {
  request.mockResolvedValueOnce(
    respond({ error: 'Wrong browser', code: 'OWNER_REQUIRED' }, 403),
  );
  await expect(createSoloWorkspace(campaignId, input)).rejects.toMatchObject({
    message: 'Wrong browser',
    code: 'OWNER_REQUIRED',
  });
  request.mockResolvedValueOnce(respond({ campaignId: 'another' }));
  await expect(createSoloWorkspace(campaignId, input)).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(2);
});
it('binds desk, battle and application receipts to the original ids and exposes a conflict without re-posting it', async () => {
  const matchId = 'match:one';
  const controller = new AbortController();
  const desk = {
    campaignId,
    offers: [],
    units: [],
    pilots: [],
    rules: {},
    head: {},
  };
  const battle = {
    session: { id: matchId, config: { campaignId }, events: [] },
    expectedEvents: 1,
  };
  request
    .mockResolvedValueOnce(respond({ desk }))
    .mockResolvedValueOnce(respond({ battle }));
  await expect(
    getSoloScreen(campaignId, undefined, controller.signal),
  ).resolves.toEqual({ desk });
  await expect(getSoloScreen(campaignId, matchId)).resolves.toEqual({ battle });
  expect(request).toHaveBeenCalledWith(
    path,
    expect.objectContaining({ signal: controller.signal, cache: 'no-store' }),
  );
  expect(request).toHaveBeenCalledWith(
    path + '?matchId=match%3Aone',
    expect.objectContaining({ credentials: 'same-origin' }),
  );
  request.mockResolvedValueOnce(
    respond({ desk: { ...desk, campaignId: 'other' } }),
  );
  await expect(getSoloScreen(campaignId)).rejects.toThrow();
  request.mockResolvedValueOnce(respond({ battle }));
  await expect(getSoloScreen(campaignId, 'other')).rejects.toThrow();
  request.mockResolvedValueOnce(
    respond({ receipt: { campaignId, matchId: 'other' } }),
  );
  await expect(
    sendSoloCommand(campaignId, { kind: 'Apply', matchId }),
  ).rejects.toThrow();
  request.mockResolvedValueOnce(
    respond({ error: 'Review changed rules', code: 'STALE_REVIEW' }, 409),
  );
  await expect(
    sendSoloCommand(campaignId, { kind: 'Cancel', launchId: 'one' }),
  ).rejects.toMatchObject({
    message: 'Review changed rules',
    code: 'STALE_REVIEW',
  });
  expect(request).toHaveBeenCalledTimes(6);
});
it('refuses a malformed success or missing receipt instead of presenting an applied result', async () => {
  request.mockResolvedValueOnce(respond({})).mockResolvedValueOnce(respond({}));
  await expect(getSoloScreen(campaignId)).rejects.toThrow();
  await expect(
    sendSoloCommand(campaignId, { kind: 'Apply', matchId: 'm1' }),
  ).rejects.toThrow();
});
it('accepts explicit unavailable settings only for recovery, never with a new offer or live review', async () => {
  const desk = {
    campaignId,
    head: {},
    pilots: [],
    units: [],
    rules: null,
    offers: [],
    operation: null,
  };
  request.mockResolvedValueOnce(respond({ desk }));
  await expect(getSoloScreen(campaignId)).resolves.toEqual({ desk });
  for (const invalid of [
    { rules: undefined },
    { rules: false },
    { offers: [{}] },
    { operation: { kind: 'review' } },
  ]) {
    request.mockResolvedValueOnce(respond({ desk: { ...desk, ...invalid } }));
    await expect(getSoloScreen(campaignId)).rejects.toThrow(/did not match/);
  }
});
