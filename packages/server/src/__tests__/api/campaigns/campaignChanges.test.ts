import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';
import { EventEmitter } from 'node:events';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { announceCampaignSave } from '@/lib/campaign/delivery/campaignSaveNotices';
import { CAMPAIGN_CHANGES_HEADER } from '@/lib/campaign/persistence/campaignDelivery';
import {
  getCampaignHostRegistry,
  type ICampaignHostRegistryEntry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import { DOOR_GUEST_HEADER } from '@/lib/server/homeDoorCampaign';
import adopt from '@/pages/api/campaigns/[id]/adopt';
import changes from '@/pages/api/campaigns/[id]/changes';
import {
  readCampaign,
  saveCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  bindCampaignSessionParticipant,
  revokeCampaignSessionParticipant,
} from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import {
  bindNewSoloOwner,
  storedSoloOwnerId,
} from '@/services/campaignPersistence/SoloCampaignStore';
import { insertSoloWorkspace } from '@/services/campaignPersistence/SoloWorkspaceStore';
import { getSQLiteService } from '@/services/persistence/SQLiteService';

import {
  create,
  id,
  next,
  requestItem,
  seed,
  startHost,
  useDeliveryDatabase,
} from './campaignDeliveryFixture';
import { bearerOf, mintIdentity } from './campaignJournalEffectsFixture';

function poll(
  instance: string,
  after = '0',
  headers: Record<string, string> = {},
) {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>(
    { method: 'GET', query: { id, instance, after }, headers },
    { eventEmitter: EventEmitter },
  );
  const done = changes(req, res);
  return { req, res, done };
}

async function answer(
  instance: string,
  after = '0',
  headers: Record<string, string> = {},
) {
  const { done, res } = poll(instance, after, headers);
  await done;
  return res;
}

async function adoptCopy(headers: Record<string, string> = {}) {
  const { envelope } = create();
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'POST',
    query: { id },
    body: { envelope },
    headers,
  });
  await adopt(req, res);
  expect(res.statusCode).toBe(201);
  return res;
}

describe('campaign source version notifications', () => {
  useDeliveryDatabase();

  it('offers notices with an adoption, and wakes its window on the next save', async () => {
    const res = await adoptCopy();
    expect(res.getHeader(CAMPAIGN_CHANGES_HEADER)).toBe('1');
    const record = res._getJSONData() as SerializedCampaign;
    jest.useFakeTimers();
    const wait = poll(record.instanceId, String(record.version));
    await jest.advanceTimersByTimeAsync(0);
    expect(wait.res._isEndCalled()).toBe(false);
    expect((await requestItem(next(record))).statusCode).toBe(200);
    await jest.advanceTimersByTimeAsync(0);
    await wait.done;
    expect(wait.res._getJSONData()).toEqual({
      campaignId: id,
      instanceId: record.instanceId,
      version: record.version + 1,
    });
  });

  it('offers no notices to a door guest with an adoption', async () => {
    const res = await adoptCopy({ [DOOR_GUEST_HEADER]: id });
    expect(res.getHeader(CAMPAIGN_CHANGES_HEADER)).toBeUndefined();
  });

  it('offers no notices with an adoption once a host has the campaign', async () => {
    jest
      .spyOn(getCampaignHostRegistry(), 'liveEntryFor')
      .mockImplementation(() =>
        readCampaign(id).kind === 'ok'
          ? ({} as ICampaignHostRegistryEntry)
          : null,
      );
    const res = await adoptCopy();
    expect(res.getHeader(CAMPAIGN_CHANGES_HEADER)).toBeUndefined();
  });

  it('repeats only the head until the client advances its cursor', async () => {
    const { instanceId } = await seed();
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await answer(instanceId);
      expect(res.statusCode).toBe(200);
      expect(res.getHeader('Cache-Control')).toBe('no-store');
      expect(res._getJSONData()).toEqual({
        campaignId: id,
        instanceId,
        version: 1,
      });
    }
    expect((await answer('another-host')).statusCode).toBe(409);
    expect((await answer(instanceId, '2')).statusCode).toBe(409);
    for (const bad of ['-1', '1x', '0.5', '', '9007199254740992']) {
      expect((await answer(instanceId, bad)).statusCode).toBe(400);
    }
  });

  it('skips payload and journal reads while the same database is idle', async () => {
    const { instanceId } = await seed();
    const db = getSQLiteService().getDatabase();
    const prepares = jest.spyOn(db, 'prepare');
    const reads = () =>
      prepares.mock.calls.filter(([sql]) =>
        /SELECT payload FROM campaigns|FROM event_journal_events/.test(sql),
      );
    expect((await answer(instanceId)).statusCode).toBe(200);
    expect(reads().length).toBeGreaterThan(0);
    prepares.mockClear();
    jest.useFakeTimers();
    const quiet = poll(instanceId, '1');
    await jest.advanceTimersByTimeAsync(20_000);
    await quiet.done;
    expect(quiet.res.statusCode).toBe(204);
    expect(reads()).toEqual([]);
    db.prepare('UPDATE campaigns SET version = version + 1 WHERE id = ?').run(
      id,
    );
    expect((await answer(instanceId)).statusCode).toBe(409);
  });

  it('rejects an absent row even if the client names a host', async () => {
    expect((await answer('another-host')).statusCode).toBe(404);
  });

  it('wakes both windows on commit and stays quiet for stale saves', async () => {
    const record = await seed();
    jest.useFakeTimers();
    const waits = [poll(record.instanceId, '1'), poll(record.instanceId, '1')];
    expect(
      (await requestItem({ ...next(record), baseVersion: 0 })).statusCode,
    ).toBe(409);
    await jest.advanceTimersByTimeAsync(0);
    for (const { res } of waits) expect(res._isEndCalled()).toBe(false);
    expect((await requestItem(next(record))).statusCode).toBe(200);
    await jest.advanceTimersByTimeAsync(0);
    for (const { res, done } of waits) {
      expect(res._isEndCalled()).toBe(true);
      await done;
      expect(res._getJSONData()).toEqual({
        campaignId: id,
        instanceId: record.instanceId,
        version: 2,
      });
      expect(res.listenerCount('close')).toBe(0);
    }
    expect(jest.getTimerCount()).toBe(0);
  });

  it('rereads on timeout for a writer in another process and expires a quiet wait', async () => {
    const record = await seed();
    jest.useFakeTimers();
    const first = poll(record.instanceId, '1');
    await jest.advanceTimersByTimeAsync(19_999);
    expect(first.res._isEndCalled()).toBe(false);
    expect(saveCampaign(next(record).envelope, 1).kind).toBe('ok');
    await jest.advanceTimersByTimeAsync(1);
    await first.done;
    expect(first.res._getJSONData()).toEqual({
      campaignId: id,
      instanceId: record.instanceId,
      version: 2,
    });
    const quiet = poll(record.instanceId, '2');
    await jest.advanceTimersByTimeAsync(20_000);
    await quiet.done;
    expect(quiet.res.statusCode).toBe(204);
    expect(quiet.res._getData()).toBe('');
    expect(jest.getTimerCount()).toBe(0);
  });

  it.each(['aborted', 'close'])(
    'drops a disconnected wait on %s without answering it',
    async (event) => {
      const { instanceId } = await seed();
      jest.useFakeTimers();
      const { req, res, done } = poll(instanceId, '1');
      await jest.advanceTimersByTimeAsync(0);
      expect(jest.getTimerCount()).toBe(1);
      if (event === 'close') res.emit('close');
      else req.emit('aborted');
      await done;
      expect(jest.getTimerCount()).toBe(0);
      expect(res.listenerCount('close')).toBe(0);
      expect(req.listenerCount('aborted')).toBe(0);
      expect(res._isEndCalled()).toBe(false);
    },
  );

  it('refuses door guests, live members, missing bearers and an old wait across a host switch', async () => {
    const record = await seed();
    const { instanceId } = record;
    expect(
      (await answer(instanceId, '0', { [DOOR_GUEST_HEADER]: id })).statusCode,
    ).toBe(403);
    const pending = poll(instanceId, '1');
    const host = await startHost(record);
    const member = await bearerOf(await mintIdentity('delivery-member'));
    expect((await answer(instanceId)).statusCode).toBe(401);
    expect(
      (
        await answer(instanceId, '0', {
          authorization: 'Bearer ' + member.wire,
        })
      ).statusCode,
    ).toBe(403);
    expect((await answer(instanceId, '0', host)).statusCode).toBe(200);
    expect((await requestItem(next(record), host)).statusCode).toBe(200);
    await pending.done;
    expect(pending.res.statusCode).toBe(403);
    expect(pending.res._getData()).toBe('');
  });

  it('stops an admitted host wait when its seat was revoked during the wait', async () => {
    const record = await seed();
    const host = await startHost(record);
    const live = getCampaignHostRegistry().liveEntryFor(id);
    if (!live) throw new Error('missing live host');
    const seat = {
      campaignId: id,
      sessionId: live.matchId,
      participantId: live.hostPlayerId,
    };
    bindCampaignSessionParticipant({
      ...seat,
      seat: 'gm',
      boundAt: '2026-10-20T00:00:00.000Z',
    });
    expect((await answer(record.instanceId, '0', host)).statusCode).toBe(200);
    jest.useFakeTimers();
    const pending = poll(record.instanceId, '1', host);
    await jest.advanceTimersByTimeAsync(0);
    expect(pending.res._isEndCalled()).toBe(false);
    expect(
      revokeCampaignSessionParticipant({
        ...seat,
        revokedAt: '2026-10-21T00:00:00.000Z',
      }),
    ).toBe(true);
    expect(saveCampaign(next(record).envelope, 1).kind).toBe('ok');
    announceCampaignSave(id);
    await pending.done;
    expect(pending.res.statusCode).toBe(403);
    expect(pending.res._getData()).toBe('');
    expect(
      (await requestItem(undefined, host)).getHeader(CAMPAIGN_CHANGES_HEADER),
    ).toBeUndefined();
  });

  it('does not advertise or serve a replica or a private workspace', async () => {
    const record = await seed();
    const db = getSQLiteService().getDatabase();
    const set = db.prepare('UPDATE campaigns SET payload = ? WHERE id = ?');
    set.run(
      JSON.stringify({
        ...record,
        authority: {
          role: 'replica',
          sourceInstanceId: 'elsewhere',
          grantId: 'a',
          scopes: ['campaign'],
        },
      }),
      id,
    );
    expect(
      (await requestItem()).getHeader(CAMPAIGN_CHANGES_HEADER),
    ).toBeUndefined();
    expect((await answer(record.instanceId)).statusCode).toBe(403);
    set.run(JSON.stringify(record), id);
    db.transaction(() => {
      bindNewSoloOwner(db, id, record.instanceId, 'journal');
      const owner = storedSoloOwnerId(db, id);
      if (!owner) throw new Error('missing owner');
      insertSoloWorkspace(db, id, owner, 'digest');
    })();
    expect((await answer(record.instanceId)).statusCode).toBe(403);
  });
});
