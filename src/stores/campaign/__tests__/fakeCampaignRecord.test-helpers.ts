/** The campaign item route over one versioned record, for campaign tests. */

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { jsonResponse } from './stubCampaignStore.test-helpers';

/**
 * A read answers the record; a PUT stores only over the version it was made
 * from, and answers the conflict otherwise. Only `isTypedConflict` names the
 * reason and the recovery in it, as the real route does.
 */
export function answerCampaignRequest(
  server: { record: SerializedCampaign | null },
  init?: { method?: string; body?: string },
  isTypedConflict = false,
): Response {
  if ((init?.method ?? 'GET').toUpperCase() !== 'PUT') {
    return server.record
      ? jsonResponse(200, server.record)
      : jsonResponse(404, {});
  }
  const body = JSON.parse(init?.body ?? '{}') as {
    envelope: SerializedCampaign;
    baseVersion: number;
  };
  const current = server.record?.version ?? 0;
  if (body.baseVersion !== current) {
    return jsonResponse(409, {
      kind: 'conflict',
      ...(isTypedConflict && {
        reason: 'base-state-unavailable',
        recoveryAction: 'resync-to-active-head',
        conflictingFields: [],
        currentVersion: current,
      }),
      current: server.record,
    });
  }
  server.record = { ...body.envelope, version: current + 1 };
  return jsonResponse(200, server.record);
}

/** Each request answers on the next turn, including the backup read after a save. */
export function serveCampaign(): { record: SerializedCampaign | null } {
  const server: { record: SerializedCampaign | null } = { record: null };
  jest.spyOn(global, 'fetch').mockImplementation(async (url, init) => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (String(url).endsWith('/shared-log'))
      return jsonResponse(200, { backup: null });
    return answerCampaignRequest(
      server,
      init as { method?: string; body?: string },
    );
  });
  return server;
}
