import type { NextApiRequest, NextApiResponse } from 'next';

import improveGunneryHandler from '@/pages/api/pilots/[id]/improve-gunnery';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getPilotService } from '@/services/pilots';

jest.mock('@/services/persistence/SQLiteService');
jest.mock('@/services/pilots');
jest.mock('@/api-routes/legacySoloWorkspaceGuard', () => ({
  ...jest.requireActual('@/api-routes/legacySoloWorkspaceGuard'),
  pilotHeldBySoloWorkspace: () => false,
}));

const service = {
  getPilot: jest.fn(() => ({
    id: 'p1',
    skills: { gunnery: 5, piloting: 5 },
    career: { xp: 90 },
  })),
  canImproveGunnery: jest.fn(() => ({ canImprove: true, cost: 8 })),
  improveGunnery: jest.fn(() => ({ success: true })),
};

async function improve(campaign: Record<string, unknown>) {
  const res = { status: jest.fn(), json: jest.fn(), setHeader: jest.fn() };
  res.status.mockReturnValue(res);
  await improveGunneryHandler(
    {
      method: 'POST',
      query: { id: 'p1' },
      body: { campaign },
    } as unknown as NextApiRequest,
    res as unknown as NextApiResponse,
  );
  return {
    status: res.status.mock.calls[0][0],
    body: res.json.mock.calls[0][0],
  };
}

describe('improve-gunnery with paid training', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getSQLiteService as jest.Mock).mockReturnValue({
      initialize: jest.fn(),
      getDatabase: jest.fn(),
    });
    (getPilotService as jest.Mock).mockReturnValue(service);
  });

  // Gunnery 5 to 4 reaches Regular: 1,000,000 C-bills.
  it('leaves a step that costs C-bills to the campaign save', async () => {
    const { status, body } = await improve({ trainingCostsMoney: true });
    expect(status).toBe(400);
    expect(body.error).toMatch(/costs C-bills/);
    expect(service.improveGunnery).not.toHaveBeenCalled();
  });

  it('charges nothing for a campaign that does not pay for training', async () => {
    const { status, body } = await improve({});
    expect(status).toBe(200);
    expect(service.improveGunnery).toHaveBeenCalledTimes(1);
  });
});
