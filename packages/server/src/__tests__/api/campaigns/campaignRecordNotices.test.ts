import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';
import { EventEmitter } from 'node:events';

import { subscribeToCampaignSaves } from '@/lib/campaign/delivery/campaignSaveNotices';
import {
  saveCoopRecord,
  writableCoopRecord,
} from '@/lib/multiplayer/server/coopCampaignRecord';
import changes from '@/pages/api/campaigns/[id]/changes';
import {
  campaignRecordRow,
  deleteCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import { materializeCampaignSourceRow } from '@/services/campaignPersistence/campaignSourceMaterialization';
import { getSQLiteService } from '@/services/persistence/SQLiteService';

import {
  id,
  seed,
  startHost,
  useDeliveryDatabase,
} from './campaignDeliveryFixture';

describe('campaign changes from writers outside the item route', () => {
  useDeliveryDatabase();

  it('answers an open host window as soon as the server saves a co-op record', async () => {
    const record = await seed();
    const headers = await startHost(record);
    const stored = writableCoopRecord(id);
    if (!stored) throw new Error('missing co-op record');
    jest.useFakeTimers();
    const { req, res } = createMocks<NextApiRequest, NextApiResponse>(
      {
        method: 'GET',
        query: { id, instance: record.instanceId, after: '1' },
        headers,
      },
      { eventEmitter: EventEmitter },
    );
    // Opening a host's wait verifies their seat asynchronously. A save before
    // its first read would pass even if the writer never woke anyone.
    const parked = Promise.withResolvers<void>();
    Object.assign(req, { _mpWait: () => parked.resolve() });
    const done = changes(req, res);
    await parked.promise;
    const wake = jest.fn();
    const detach = subscribeToCampaignSaves(id, wake);
    try {
      expect(res._isEndCalled()).toBe(false);
      await saveCoopRecord(stored, stored.body, '2026-12-31T00:00:00.000Z');
      await jest.advanceTimersByTimeAsync(0);
      expect(wake).toHaveBeenCalledTimes(1);
      // A waking route re-verifies the host before answering.
      await done;
      expect(res._isEndCalled()).toBe(true);
    } finally {
      detach();
      if (!res._isEndCalled()) res.emit('close');
    }
    expect(res.statusCode).toBe(200);
    expect(res._getJSONData()).toEqual({
      campaignId: id,
      instanceId: record.instanceId,
      version: 2,
    });
  });

  it('does not announce a rolled-back batch or wake an unrelated campaign', async () => {
    const record = await seed();
    const db = getSQLiteService().getDatabase();
    const observed: unknown[] = [];
    const wrong = jest.fn();
    const detach = subscribeToCampaignSaves(id, () => {
      observed.push({
        insideTransaction: db.inTransaction,
        version: db
          .prepare('SELECT version FROM campaigns WHERE id = ?')
          .pluck()
          .get(id),
      });
    });
    const other = subscribeToCampaignSaves('another-campaign', wrong);
    try {
      const update = db.transaction((fail: boolean) => {
        campaignRecordRow.write(db, { ...record, version: 2 });
        if (fail) throw new Error('abort after row update');
      });
      expect(() => update(true)).toThrow('abort after row update');
      await Promise.resolve();
      expect(observed).toEqual([]);
      update(false);
      await Promise.resolve();
      expect(observed).toEqual([{ insideTransaction: false, version: 2 }]);
      expect(wrong).not.toHaveBeenCalled();
    } finally {
      other();
      detach();
    }
  });

  it('wakes on a committed source materialization, stays quiet on replay and wakes on deletion', async () => {
    const record = await seed();
    const db = getSQLiteService().getDatabase();
    const wake = jest.fn();
    const detach = subscribeToCampaignSaves(id, wake);
    try {
      const materialize = db.transaction(() =>
        materializeCampaignSourceRow(db, {
          campaignId: id,
          expectedRowVersion: 1,
          fenceRevision: 3,
          record,
          nextVersion: 2,
        }),
      );
      expect(materialize().kind).toBe('ok');
      await Promise.resolve();
      expect(wake).toHaveBeenCalledTimes(1);
      expect(materialize().kind).toBe('noop');
      await Promise.resolve();
      expect(wake).toHaveBeenCalledTimes(1);
      expect(deleteCampaign(id).kind).toBe('ok');
      await Promise.resolve();
      expect(wake).toHaveBeenCalledTimes(2);
    } finally {
      detach();
    }
  });
});
