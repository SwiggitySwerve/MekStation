import type { ICampaign } from '@/types/campaign/Campaign';

import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';

export function jsonResponse(payload: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  } as Response;
}

/** A fetch mock that answers every request with `response`. */
export function fetchReturning(response: Response | (() => Promise<never>)) {
  return jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>(async () =>
    typeof response === 'function' ? response() : response,
  );
}

/** The "Gray Dawn" campaign with its one active Border Raid contract. */
export function makeCampaign(
  scenarioIds: readonly string[] = [],
): Pick<ICampaign, 'id' | 'name' | 'currentDate' | 'missions'> {
  const mission = createContract({
    id: 'contract-1',
    name: 'Border Raid',
    employerId: 'davion',
    targetId: 'liao',
    status: MissionStatus.ACTIVE,
    scenarioIds: [...scenarioIds],
    description: 'Raid across the border.',
  });
  return {
    id: 'campaign-1',
    name: 'Gray Dawn',
    currentDate: new Date('3025-06-15T00:00:00.000Z'),
    missions: new Map([[mission.id, mission]]),
  };
}
