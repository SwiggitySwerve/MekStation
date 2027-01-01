import type { NextApiRequest, NextApiResponse } from 'next';

import { subscribeToCampaignSaves } from '@/lib/campaign/delivery/campaignSaveNotices';
import { campaignSourceVersion } from '@/lib/campaign/delivery/campaignSourceVersion';
import { getCampaignHostRegistry } from '@/lib/multiplayer/server/CampaignHostRegistry';

import { deliveryRefusal, stillCampaignWriter } from './campaignDelivery';
import { isDoorGuest } from './doorGuest';
import {
  initializeApiDatabase,
  queryStringParam,
  rejectUnexpectedMethod,
} from './routeHelpers';

const WAIT_MS = 20_000;

/**
 * `answer` in multiplayerHttpServer.js puts this on each request. Next and the
 * API server both hand the route that same request.
 */
interface IServedRequest {
  readonly _mpWait?: (leave: () => void) => void;
}

/** One bounded wait. The caller acknowledges a version by asking after it. */
export default async function campaignChanges(
  req: NextApiRequest,
  res: NextApiResponse,
): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  if (rejectUnexpectedMethod(req, res, ['GET'])) return;
  const id = queryStringParam(req, 'id');
  const instance = queryStringParam(req, 'instance');
  const cursor = queryStringParam(req, 'after');
  const after = Number(cursor);
  if (
    !id ||
    !instance ||
    !cursor ||
    !/^\d+$/.test(cursor) ||
    !Number.isSafeInteger(after)
  ) {
    res.status(400).end();
    return;
  }
  if (isDoorGuest(req)) {
    res.status(403).end();
    return;
  }
  if (!initializeApiDatabase(res) || req.aborted || res.destroyed) return;

  const live = getCampaignHostRegistry().liveEntryFor(id);
  let expired = false;
  let closed = false;
  let stopping = false;
  let wake: () => void;
  const close = () => {
    closed = true;
    wake();
  };
  const leave = () => {
    stopping = true;
    wake();
  };
  req.once('aborted', close);
  res.once('close', close);
  const timer = setTimeout(() => {
    expired = true;
    wake();
  }, WAIT_MS);
  try {
    while (!closed) {
      // Register before checking authority or state. A save while a bearer
      // verifies still wakes this wait, even if the first read missed it.
      const signal = new Promise<void>((resolve) => {
        wake = resolve;
      });
      const detach = subscribeToCampaignSaves(id, () => wake());
      try {
        const refusal = await deliveryRefusal(req, live);
        if (closed) return;
        if (refusal || !stillCampaignWriter(id, live)) {
          res.status(refusal ?? 403).end();
          return;
        }
        const source = campaignSourceVersion(id);
        if (typeof source === 'number') {
          res.status(source).end();
          return;
        }
        if (source.instanceId !== instance || source.version < after) {
          res.status(409).end();
          return;
        }
        if (source.version > after) {
          res.status(200).json({
            campaignId: id,
            instanceId: instance,
            version: source.version,
          });
          return;
        }
        if (expired) {
          res.status(204).end();
          return;
        }
        if (stopping) {
          // As the server answers whoever asks from now on. The window asks
          // again, with the same cursor, once it is back.
          res.setHeader('Connection', 'close');
          res.status(503).end();
          return;
        }
        (req as IServedRequest)._mpWait?.(leave);
        await signal;
      } finally {
        detach();
      }
    }
  } finally {
    clearTimeout(timer);
    req.off('aborted', close);
    res.off('close', close);
  }
}
