/** A small stand-in for the live campaign store, and JSON answers for fetch. */

import type { StoreApi } from 'zustand';

import { createStore } from 'zustand/vanilla';

import type { ICampaignCacheKey } from '@/lib/campaign/persistence/campaignCacheKey';
import type { ICampaign } from '@/types/campaign/Campaign';

import { registerCampaignStoreAccessor } from '../campaignStoreAccessor';

export interface StubCampaignStore {
  campaign: ICampaign | null;
  rehydratedCampaignId: string | null;
  cachedCampaignKey: ICampaignCacheKey | null;
  setCachedCampaignKey: (key: ICampaignCacheKey | null) => void;
  updateCampaign: (updates: Partial<ICampaign>) => void;
  switchCampaign: (campaign: ICampaign) => void;
}

/** Make a stand-in that holds the campaign, and register it as the live store. */
export function registerStubCampaignStore(
  campaign: ICampaign | null,
  held: Partial<
    Pick<StubCampaignStore, 'rehydratedCampaignId' | 'cachedCampaignKey'>
  > = {},
): StoreApi<StubCampaignStore> {
  const store = createStore<StubCampaignStore>((set, get) => ({
    campaign,
    rehydratedCampaignId: null,
    cachedCampaignKey: null,
    ...held,
    setCachedCampaignKey: (key) => set({ cachedCampaignKey: key }),
    updateCampaign: (updates) => {
      const current = get().campaign;
      set({
        campaign: current ? { ...current, ...updates } : (updates as ICampaign),
      });
    },
    switchCampaign: (next) => set({ campaign: next }),
  }));
  registerCampaignStoreAccessor(
    () =>
      store as unknown as ReturnType<
        Parameters<typeof registerCampaignStoreAccessor>[0]
      >,
  );
  return store;
}

export function jsonResponse(status: number, body: unknown = {}): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}
