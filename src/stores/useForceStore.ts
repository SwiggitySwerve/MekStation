/**
 * Uses API routes for persistence to avoid bundling SQLite in the browser.
 * Campaign roster ownership lives in the campaign `useForcesStore`; this store
 * owns standalone force summaries, validation, and force API actions.
 */

import { create } from 'zustand';

import { createForceApiActions } from './useForceStore.apiActions';
import { getForceSummariesLogic } from './useForceStore.helpers';
import { ForceStore } from './useForceStore.types';

export const useForceStore = create<ForceStore>((set, get) => ({
  forces: [],
  isLoading: false,
  error: null,
  searchQuery: '',
  validations: new Map(),
  ...createForceApiActions(set, get),

  getForce: (id: string) => {
    return get().forces.find((f) => f.id === id);
  },

  // Set search query
  setSearchQuery: (query: string) => {
    set({ searchQuery: query });
  },

  // Get filtered forces
  getFilteredForces: () => {
    const { forces, searchQuery } = get();
    if (!searchQuery) return forces;

    const lowerQuery = searchQuery.toLowerCase();
    return forces.filter(
      (f) =>
        f.name.toLowerCase().includes(lowerQuery) ||
        f.affiliation?.toLowerCase().includes(lowerQuery) ||
        f.description?.toLowerCase().includes(lowerQuery),
    );
  },

  getForceSummaries: () => {
    return getForceSummariesLogic(get().forces);
  },

  // Clear error
  clearError: () => {
    set({ error: null });
  },
}));

export function useForceSelector<T>(selector: (state: ForceStore) => T): T {
  return useForceStore(selector);
}
