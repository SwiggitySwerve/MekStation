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

  // Gunnery 5 to 4 reaches Regular: 100 support points, 1,000,000 C-bills.
  it('refuses in words and takes no XP when the funds are short', async () => {
    const { status, body } = await improve({
      trainingCostsMoney: true,
      funds: 999_999,
    });
    expect(status).toBe(400);
    expect(body.error).toMatch(/^Training costs .*1,000,000/);
    expect(service.improveGunnery).not.toHaveBeenCalled();
  });

  it('takes the XP and names the charge when the funds cover it', async () => {
    const { status, body } = await improve({
      trainingCostsMoney: true,
      funds: 1_000_000,
    });
    expect(status).toBe(200);
    expect(body.trainingCost).toBe(1_000_000);
    expect(service.improveGunnery).toHaveBeenCalledTimes(1);
  });

  it('charges nothing for a campaign that does not pay for training', async () => {
    const { status, body } = await improve({ funds: 0 });
    expect(status).toBe(200);
    expect(body).not.toHaveProperty('trainingCost');
  });
});
