import { StoreApi } from 'zustand';

import { logger } from '@/utils/logger';
import { isValidUUID, generateUUID } from '@/utils/uuid';

import { safeGetItem, safeRemoveItem } from './clientSafeStorage';
import { withCurrentEquipmentIds } from './currentEquipmentIds';

// =============================================================================
// Types
// =============================================================================

/**
 * Base state interface - all states must have an id
 */
export interface BaseStoreState {
  readonly id: string;
}

/**
 * Configuration for creating a store registry
 */
export interface StoreRegistryConfig<
  TStore extends BaseStoreState,
  TState extends BaseStoreState,
  TOptions,
> {
  /** Prefix for localStorage keys (e.g., 'megamek-unit') */
  readonly storageKeyPrefix: string;

  /** Name for logging (e.g., 'UnitStoreRegistry') */
  readonly registryName: string;

  /** Create a store from a full state object */
  readonly createStore: (state: TState) => StoreApi<TStore>;

  /** Create a new store with options (generates new ID internally) */
  readonly createNewStore: (options: TOptions) => StoreApi<TStore>;

  /** Create default state from options and a validated ID */
  readonly createDefaultState: (options: TOptions, id: string) => TState;

  /** Optional: merge saved state with default state during hydration */
  readonly mergeState?: (
    defaultState: TState,
    savedState: Partial<TState>,
    id: string,
  ) => TState;
}

/**
 * Store registry interface
 */
export interface StoreRegistry<
  TStore extends BaseStoreState,
  TState extends BaseStoreState,
  TOptions,
> {
  /** Get a store by ID */
  get: (id: string) => StoreApi<TStore> | undefined;

  /** Get all store IDs */
  getAllIds: () => string[];

  /** Register an existing store */
  register: (store: StoreApi<TStore>) => void;

  /** Create and register a new store */
  createAndRegister: (options: TOptions) => StoreApi<TStore>;

  /** Register a store built from a full state, or return the one under its ID */
  createFromFullState: (state: TState, context: string) => StoreApi<TStore>;

  /** Hydrate from localStorage or create new */
  hydrateOrCreate: (id: string, fallbackOptions: TOptions) => StoreApi<TStore>;

  /** Unregister a store (keeps localStorage) */
  unregister: (id: string) => boolean;

  /** Clear all stores */
  clearAll: (clearStorage?: boolean) => void;

  /** Validate an ID, returning a valid UUID */
  ensureValidId: (id: string | undefined | null, context: string) => string;
}

// =============================================================================
// Factory
// =============================================================================

/**
 * Create a store registry with common operations
 */
export function createStoreRegistry<
  TStore extends BaseStoreState,
  TState extends BaseStoreState,
  TOptions,
>(
  config: StoreRegistryConfig<TStore, TState, TOptions>,
): StoreRegistry<TStore, TState, TOptions> {
  const {
    storageKeyPrefix,
    registryName,
    createStore,
    createNewStore,
    createDefaultState,
    mergeState,
  } = config;

  // Internal store map
  const stores = new Map<string, StoreApi<TStore>>();

  /**
   * Validate and potentially repair an ID
   */
  function ensureValidId(
    id: string | undefined | null,
    context: string,
  ): string {
    if (id && isValidUUID(id)) {
      return id;
    }

    const newId = generateUUID();
    logger.warn(
      `[${registryName}] ${context}: Invalid ID "${id || '(missing)'}" replaced with "${newId}"`,
    );
    return newId;
  }

  /**
   * Get storage key for an ID
   */
  function getStorageKey(id: string): string {
    return `${storageKeyPrefix}-${id}`;
  }

  return {
    get: (id: string) => stores.get(id),

    getAllIds: () => Array.from(stores.keys()),

    register: (store: StoreApi<TStore>) => {
      stores.set(store.getState().id, store);
    },

    createAndRegister: (options: TOptions) => {
      const store = createNewStore(options);
      stores.set(store.getState().id, store);
      return store;
    },

    createFromFullState: (state: TState, context: string) => {
      const validId = ensureValidId(state.id, context);

      const existing = stores.get(validId);
      if (existing) {
        logger.warn(
          `${registryName} ${validId} already exists, returning existing`,
        );
        return existing;
      }

      const store = createStore({ ...state, id: validId });
      stores.set(store.getState().id, store);
      store.setState((current) => ({ ...current, lastModifiedAt: Date.now() }));
      return store;
    },

    hydrateOrCreate: (id: string, fallbackOptions: TOptions) => {
      const validId = ensureValidId(id, 'hydrateOrCreate');

      // Check if already in registry
      const existing = stores.get(validId);
      if (existing) {
        return existing;
      }

      // Try to load from localStorage
      const storageKey = getStorageKey(validId);
      const savedState = safeGetItem(storageKey);

      if (savedState) {
        try {
          const parsed = JSON.parse(savedState) as { state?: Partial<TState> };
          const state = parsed.state;

          if (state) {
            // Create store with saved state merged with defaults
            const defaultState = createDefaultState(fallbackOptions, validId);

            const finalState = mergeState
              ? mergeState(defaultState, state, validId)
              : ({
                  ...defaultState,
                  ...state,
                  id: validId,
                } as TState);

            const store = createStore(withCurrentEquipmentIds(finalState));
            stores.set(validId, store);
            return store;
          }
        } catch (e) {
          logger.warn(
            `Failed to hydrate ${registryName} ${validId}, creating new:`,
            e,
          );
        }
      }

      // Create new store with fallback options
      const store = createNewStore({
        ...fallbackOptions,
        id: validId,
      } as TOptions);
      stores.set(validId, store);
      return store;
    },

    unregister: (id: string) => stores.delete(id),

    clearAll: (clearStorage = false) => {
      if (clearStorage) {
        Array.from(stores.keys()).forEach((id) => {
          safeRemoveItem(getStorageKey(id));
        });
      }
      stores.clear();
    },

    ensureValidId,
  };
}
