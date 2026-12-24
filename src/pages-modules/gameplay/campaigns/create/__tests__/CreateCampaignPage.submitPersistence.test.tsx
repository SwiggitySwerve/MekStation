import type { NextRouter } from 'next/router';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { clientSafeStorage } from '@/stores/utils/clientSafeStorage';
import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';

import {
  resetCampaignCreationSubmitState,
  submitCampaignCreation,
} from '../CreateCampaignPage.submit';

const originalFetch = global.fetch;
const savedId = 'custom-whm-6r-saved';

function resetWorld(): void {
  resetCampaignCreationSubmitState();
  resetCampaignStore();
  useCampaignPersistenceStore.getState().reset();
  useCampaignRosterStore.getState().reset();
  clientSafeStorage.removeItem('campaign-store');
  clientSafeStorage.removeItem('campaign-roster-store');
}

describe('CreateCampaignPage submit persistence', () => {
  afterEach(() => {
    resetWorld();
    global.fetch = originalFetch;
  });

  it('PUTs once, retries the same id, and keeps 409 from overwriting', async () => {
    const puts: Array<{ envelope: SerializedCampaign; baseVersion: number }> =
      [];
    let phase: 'fail' | 'conflict' | 'accept' = 'fail';
    global.fetch = jest.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        const method = (init?.method ?? 'GET').toUpperCase();
        const respond = (status: number, body: unknown) =>
          ({
            ok: status >= 200 && status < 300,
            status,
            json: async () => body,
          }) as Response;
        if (!url.startsWith('/api/campaigns/') || method !== 'PUT') {
          return respond(200, { success: true });
        }
        const body = JSON.parse(String(init?.body)) as (typeof puts)[number];
        puts.push(body);
        if (phase === 'fail') return respond(500, { error: 'persist failed' });
        if (phase === 'conflict') {
          return respond(409, {
            ...body.envelope,
            version: 9,
            body: { ...body.envelope.body, name: 'Server Wins' },
          });
        }
        return respond(200, {
          ...body.envelope,
          version: body.baseVersion + 1,
        });
      },
    ) as jest.MockedFunction<typeof fetch>;

    resetWorld();
    const router = {
      push: jest.fn().mockResolvedValue(true),
    } as unknown as NextRouter;
    const input = {
      campaignType: CampaignType.MERCENARY,
      description: '',
      startDate: '3025-01-01',
      name: 'Persist Co.',
      pilotAssignments: {},
      router,
      selectedPilots: [],
      selectedPreset: CampaignPreset.STANDARD,
      selectedUnits: [
        {
          id: 'unit-custom-1',
          name: 'Warhammer WHM-6R Custom',
          tonnage: 70,
          unitRef: savedId,
          unitSource: 'custom' as const,
          sourceVersion: 1,
        },
      ],
      setIsSubmitting: jest.fn(),
      setLocalError: jest.fn(),
      showToast: jest.fn(),
      store: useCampaignStore(),
    };

    await submitCampaignCreation(input);
    const firstId = useCampaignStore().getState().campaign?.id;
    phase = 'conflict';
    await submitCampaignCreation(input);
    const conflictPuts = puts.slice(1);
    phase = 'accept';
    await submitCampaignCreation(input);
    const accepted = puts.at(-1)?.envelope;
    const rosterUnit = accepted?.body.rosterProjection?.units[0];
    const rootForce = accepted?.body.forces.find(
      ([, force]) => force.id === accepted.body.rootForceId,
    )?.[1];
    expect(puts.length).toBeGreaterThanOrEqual(3);
    expect(accepted?.campaignId).toBe(firstId);
    for (const { envelope } of puts) expect(envelope.campaignId).toBe(firstId);
    // The refused (409) save is not repeated and overwrites nothing.
    expect(conflictPuts).toHaveLength(1);
    expect(conflictPuts[0].baseVersion).toBe(0);
    expect(useCampaignStore().getState().campaign?.name).toBe('Persist Co.');
    expect(useCampaignPersistenceStore.getState().saveState).toBe('saved');
    // Only the accepted save leaves the page.
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(rosterUnit?.unitId).toBeTruthy();
    expect(rosterUnit?.unitId).not.toBe(savedId);
    expect(rosterUnit?.unitRef).toBe(savedId);
    expect(rosterUnit?.unitSource).toBe('custom');
    expect(rootForce?.unitIds).toContain(rosterUnit?.unitId);
    // The save carries the design's id, not its construction data.
    expect(accepted?.body.unitConfigurations ?? {}).toEqual({});
  });
});
