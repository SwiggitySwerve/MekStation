/** @jest-environment node */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';

import { CAMPAIGN_LIST_OMISSIONS_HEADER } from '@/lib/campaign/persistence/campaignListOmissions';

// Use eager imports as in the packaged app. The list reads stored summaries
// and has no reason to create a force repository or a multiplayer host.
jest.mock('@/services/forces/ForceRepository.helpers.server', () => {
  throw new Error('Campaign list loaded force calculations');
});

jest.mock('@/services/campaignPersistence/captureAssignedConstructions', () => {
  throw new Error('Campaign list loaded the campaign writer');
});

jest.mock('@/lib/campaign/persistence/serializeCampaign', () => {
  throw new Error('Empty campaign list loaded campaign serialization');
});

it('opens an empty campaign list without loading the writer, force calculations, or serializer', async () => {
  await jest.isolateModulesAsync(async () => {
    const { getSQLiteService, resetSQLiteService } =
      await import('@/services/persistence/SQLiteService');
    const db = getSQLiteService({ path: ':memory:' });
    try {
      const { default: list } = await import('@/pages/api/campaigns/index');
      const { req, res } = createMocks<NextApiRequest, NextApiResponse>();
      expect(db.isInitialized()).toBe(false);
      await list(req, res);
      expect(db.isInitialized()).toBe(true);
      expect(res._getStatusCode()).toBe(200);
      expect(res._getJSONData()).toEqual([]);
      expect(res.getHeader(CAMPAIGN_LIST_OMISSIONS_HEADER)).toBe('[]');
    } finally {
      resetSQLiteService();
    }
  });
});
