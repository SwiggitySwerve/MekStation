import assert from 'node:assert/strict';

import type { IContract } from '@/types/campaign/Mission';

import {
  readCampaign,
  saveCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';

/** Saves `mission` over the campaign's stored mission of the same id. */
export function saveMission(campaignId: string, mission: IContract): void {
  const stored = readCampaign(campaignId);
  assert.ok(stored.kind === 'ok');
  const { record } = stored;
  const saved = saveCampaign(
    {
      ...record,
      body: {
        ...record.body,
        missions: record.body.missions.map(([id, existing]) => [
          id,
          id === mission.id ? mission : existing,
        ]),
      },
    },
    record.version,
  );
  assert.equal(saved.kind, 'ok', JSON.stringify(saved));
}
