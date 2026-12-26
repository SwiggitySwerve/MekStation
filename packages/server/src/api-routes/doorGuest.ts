/**
 * What the data routes tell a friend who asks through the home door. The door
 * marks their requests with the campaign it is open for; nobody else can.
 */

import type { IncomingHttpHeaders } from 'node:http';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { DOOR_GUEST_HEADER } from '@/lib/server/homeDoorCampaign';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';

interface IAsker {
  readonly headers: IncomingHttpHeaders;
}

/** The campaign a door guest asks from; undefined for this computer's own. */
export function guestCampaign(req: IAsker): string | undefined {
  const value = req.headers[DOOR_GUEST_HEADER];
  return value === undefined ? undefined : decodeURIComponent(String(value));
}

/** Whether a friend at the home door asks, not this computer. */
export const isDoorGuest = (req: IAsker): boolean =>
  guestCampaign(req) !== undefined;

/**
 * Which encounters this asker may read, by id: a door guest only the ones the
 * campaign's own missions name.
 */
export function readableEncounters(req: IAsker): (id: string) => boolean {
  const campaignId = guestCampaign(req);
  if (campaignId === undefined) return () => true;
  const stored = readCampaign(campaignId);
  const named = new Set(
    stored.kind === 'ok'
      ? stored.record.body.missions.flatMap(
          ([, mission]) => mission.scenarioIds ?? [],
        )
      : [],
  );
  return (id) => named.has(id);
}

/**
 * The campaign record as this asker gets it: for a door guest without the
 * seed the host's dice are rolled from.
 */
export function recordFor(
  req: IAsker,
  record: SerializedCampaign,
): SerializedCampaign {
  if (guestCampaign(req) === undefined) return record;
  const { rngSeed: _hidden, ...body } = record.body;
  return { ...record, body };
}
