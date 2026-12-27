/** A small stand-in for the live campaign store, and JSON answers for fetch. */

import type { StoreApi } from 'zustand';

import { createStore } from 'zustand/vanilla';

import type { ICampaignCacheKey } from '@/lib/campaign/persistence/campaignCacheKey';
import type { IPendingWrite } from '@/lib/campaign/persistence/campaignPendingWrite';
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

export interface MarkedStubCampaignStore extends StubCampaignStore {
  pendingWrite: IPendingWrite | null;
  setPendingWrite: (marker: IPendingWrite | null) => void;
}

/** Make a stand-in that holds the campaign, and register it as the live store. */
export function registerStubCampaignStore(
  campaign: ICampaign | null,
  held: Partial<StubCampaignStore> = {},
): StoreApi<StubCampaignStore> {
  const store = createStore<StubCampaignStore>((set, get) => ({
    campaign,
    rehydratedCampaignId: null,
    cachedCampaignKey: null,
    setCachedCampaignKey: (key) => set({ cachedCampaignKey: key }),
    updateCampaign: (updates) => {
      const current = get().campaign;
      set({
        campaign: current ? { ...current, ...updates } : (updates as ICampaign),
      });
    },
    switchCampaign: (next) => set({ campaign: next }),
    ...held,
  }));
  registerCampaignStoreAccessor(
    () =>
      store as unknown as ReturnType<
        Parameters<typeof registerCampaignStoreAccessor>[0]
      >,
  );
  return store;
}

/**
 * The stand-in with a pending-write marker. A store that keeps one sends its
 * loads through the pending-write decision, so suites ask for it by name.
 */
export function registerMarkedStubCampaignStore(
  campaign: ICampaign | null,
  held: Partial<StubCampaignStore> = {},
): StoreApi<MarkedStubCampaignStore> {
  const marked: Partial<MarkedStubCampaignStore> = {
    ...held,
    pendingWrite: null,
    setPendingWrite: (pendingWrite) => store.setState({ pendingWrite }),
  };
  const store = registerStubCampaignStore(
    campaign,
    marked,
  ) as StoreApi<MarkedStubCampaignStore>;
  return store;
}

export function jsonResponse(status: number, body: unknown = {}): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}
