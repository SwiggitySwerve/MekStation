import improveGunneryHandler from '@/pages/api/pilots/[id]/improve-gunnery';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getPilotService } from '@/services/pilots';

import { createMockRequest, createMockResponse } from '../nextApiMocks';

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
  canImprove: jest.fn(() => ({ canImprove: true, cost: 8 })),
  improve: jest.fn(() => ({ success: true })),
};

async function improve(campaign: Record<string, unknown>) {
  const res = createMockResponse();
  await improveGunneryHandler(
    createMockRequest({
      method: 'POST',
      query: { id: 'p1' },
      body: { campaign },
    }),
    res,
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
    expect(service.improve).not.toHaveBeenCalled();
  });

  it('charges nothing for a campaign that does not pay for training', async () => {
    const { status, body } = await improve({});
    expect(status).toBe(200);
    expect(service.improve).toHaveBeenCalledTimes(1);
  });
});
