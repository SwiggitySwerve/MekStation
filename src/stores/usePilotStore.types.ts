/**
 * Type definitions for `usePilotStore` extracted to keep the main
 * store file under the per-file line budget. Imported by the store
 * itself and by the per-domain slice modules so each slice can typecheck
 * its `set` / `get` signatures against the same shared shape.
 */

import type { CampaignSkillTerms } from '@/lib/campaign/progression/combatSkillUpgrade';

import {
  IPilot,
  IPilotStatblock,
  PilotExperienceLevel,
  IPilotIdentity,
  IPilotSkills,
  ICreatePilotOptions,
} from '@/types/pilot';

// =============================================================================
// API Response Types (used by the api / skills slices)
// =============================================================================

export interface ListPilotsResponse {
  pilots: IPilot[];
  count: number;
}

/** The answer to a change; `pilot` is the pilot as stored after it. */
export interface PilotChangeResponse {
  success: boolean;
  id?: string;
  pilot?: IPilot;
  /** The pilots of a list that was created. */
  pilots?: readonly IPilot[];
  error?: string;
  errorCode?: string;
}

// =============================================================================
// Store State + Actions
// =============================================================================

export interface PilotStoreState {
  /** All loaded pilots */
  pilots: IPilot[];
  /** Currently selected pilot ID */
  selectedPilotId: string | null;
  /** Loading state */
  isLoading: boolean;
  /** Error message */
  error: string | null;
  /**
   * True once a list load has applied in this page session. The store is not
   * persisted, so an empty vault that never loaded is not an empty vault, and
   * one that holds only pilots changed on this page is not a complete one.
   */
  vaultLoaded: boolean;
  /** Filter: show only active pilots */
  showActiveOnly: boolean;
  /** Search query */
  searchQuery: string;
}

export interface PilotStoreActions {
  /** Load all pilots from API */
  loadPilots: () => Promise<void>;
  /** Read one pilot again after another request changed them on the server */
  refreshPilot: (id: string) => Promise<void>;
  /**
   * Have the route under `/api/pilots/[id]/` take `cost` from the pilot's
   * experience, and show the pilot.
   */
  payFromPilot: (
    id: string,
    route: string,
    request: object,
    cost: number,
  ) => Promise<PilotChangeResponse>;
  /** Create a new pilot */
  createPilot: (options: ICreatePilotOptions) => Promise<string | null>;
  /** Create all of these pilots or none; their ids in the same order */
  createPilots: (
    options: readonly ICreatePilotOptions[],
  ) => Promise<readonly string[] | null>;
  /** Create pilot from template */
  createFromTemplate: (
    level: PilotExperienceLevel,
    identity: IPilotIdentity,
  ) => Promise<string | null>;
  /** Create random pilot */
  createRandom: (
    identity: IPilotIdentity,
    skills?: IPilotSkills,
  ) => Promise<string | null>;
  /** Create statblock pilot (not persisted) */
  createStatblock: (statblock: IPilotStatblock) => IPilot;
  /** Update a pilot */
  updatePilot: (id: string, updates: Partial<IPilot>) => Promise<boolean>;
  /** Save the vault's awards for a pilot, after its earlier award saves; does not reload the list */
  savePilotAwards: (id: string) => Promise<boolean>;
  /** Delete a pilot */
  deletePilot: (id: string) => Promise<boolean>;
  /** Select a pilot */
  selectPilot: (id: string | null) => void;
  /** Get selected pilot */
  getSelectedPilot: () => IPilot | null;
  /** Improve gunnery skill, at the price of a campaign when given its terms */
  improveGunnery: (
    pilotId: string,
    terms?: CampaignSkillTerms,
  ) => Promise<boolean>;
  /** Improve piloting skill, at the price of a campaign when given its terms */
  improvePiloting: (
    pilotId: string,
    terms?: CampaignSkillTerms,
  ) => Promise<boolean>;
  /** Apply wound to pilot */
  applyWound: (pilotId: string) => Promise<boolean>;
  /** Heal pilot wounds */
  healWounds: (pilotId: string) => Promise<boolean>;
  /**
   * Purchase a Phase 5 SPA. Hits the unified endpoint with `spaId`,
   * forwarding the designation; the server decides whether the pilot is
   * still being created. Returns true on
   * success, with the new XP pool and abilities in the store.
   */
  purchaseSPA: (
    pilotId: string,
    spaId: string,
    options?: {
      designation?: import('@/types/pilot').IPilotAbilityDesignation;
    },
  ) => Promise<boolean>;
  /** Remove an SPA from a pilot (creation flow only). Refunds XP. */
  removeSPA: (pilotId: string, spaId: string) => Promise<boolean>;
  /** Set filter */
  setShowActiveOnly: (value: boolean) => void;
  /** Set search query */
  setSearchQuery: (query: string) => void;
  /** Clear error */
  clearError: () => void;
}

export type PilotStore = PilotStoreState & PilotStoreActions;

// =============================================================================
// Slice helper types (used by the api / skills slices)
// =============================================================================

/**
 * Zustand `set` signature scoped to the pilot store. Slices accept
 * this directly so they can update state via either a partial object
 * or an updater function.
 */
export type PilotSetFn = {
  (partial: Partial<PilotStore>): void;
  (fn: (state: PilotStore) => Partial<PilotStore>): void;
};

/** Zustand `get` signature scoped to the pilot store. */
export type PilotGetFn = () => PilotStore;
