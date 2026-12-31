/**
 * Shared raw access for the campaign item-route suites: the live handler with
 * its request and response mocks, a client envelope, and the stored payload
 * read and written without going through the service.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks, type Body, type RequestMethod } from 'node-mocks-http';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import idHandler from '@/pages/api/campaigns/[id]';
import { getSQLiteService } from '@/services/persistence/SQLiteService';

import { disjointCampaign } from './campaignRouteFixture';

export type Mocks = ReturnType<
  typeof createMocks<NextApiRequest, NextApiResponse>
>;

/** Invokes the live item route and resolves once the handler returns. */
export function callId(
  method: RequestMethod,
  id: string,
  body?: Body,
  headers?: Record<string, string>,
): Promise<Mocks> {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method,
    query: { id },
    body,
    headers,
  });
  return idHandler(req, res).then(() => ({ req, res }));
}

/**
 * A client envelope for `campaignId` that the genesis projection accepts.
 *
 * A create through the PUT route appends a genesis snapshot whenever journal
 * authority is on, and that projection refuses a unit claimed by two forces,
 * which the shared fixture's forces both do. Giving each force its own unit
 * keeps every create a 200 with the flag on or off.
 */
export function envelopeFor(campaignId: string): SerializedCampaign {
  return buildSerializedCampaign(
    disjointCampaign(campaignId),
    'device-test',
    1,
  );
}

/** Overwrite a stored payload without going through saveCampaign. */
export function writeStoredPayload(id: string, payload: string): void {
  getSQLiteService()
    .getDatabase()
    .prepare('UPDATE campaigns SET payload = ? WHERE id = ?')
    .run(payload, id);
}

/** Read the raw stored payload JSON for a campaign row. */
export function readStoredPayload(id: string): string {
  const row = getSQLiteService()
    .getDatabase()
    .prepare('SELECT payload FROM campaigns WHERE id = ?')
    .get(id) as { payload: string } | undefined;
  if (!row) throw new Error(`no campaign row ${id}`);
  return row.payload;
}
