import { StoreApi } from 'zustand';

import { DRAFT_PREFIX } from '@/services/persistence/customizerDraftKeys';
import { AerospaceEngineType } from '@/types/unit/AerospaceInterfaces';
import {
  AerospaceStore,
  AerospaceState,
  createDefaultAerospaceState,
  CreateAerospaceOptions,
} from '@/unit-editor/aerospaceState';
import { aerospaceEngineTypeForEngine } from '@/utils/construction/aerospace/engineRating';
import {
  calculateFuelPoints,
  FUEL_POINTS_PER_TON,
} from '@/utils/construction/aerospace/fuelCalculations';
import { logger } from '@/utils/logger';

import {
  createAerospaceStore,
  createNewAerospaceStore,
} from './useAerospaceStore';
import { createStoreRegistry } from './utils/createStoreRegistry';

function isNonNegativeFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function resolveRecordedAerospaceEngineType(
  savedState: Partial<AerospaceState>,
): AerospaceEngineType | undefined {
  if (
    savedState.aerospaceEngineType !== undefined &&
    Object.prototype.hasOwnProperty.call(
      FUEL_POINTS_PER_TON,
      savedState.aerospaceEngineType,
    )
  ) {
    return savedState.aerospaceEngineType;
  }
  return savedState.engineType === undefined
    ? undefined
    : aerospaceEngineTypeForEngine(savedState.engineType);
}

/**
 * Resolve persisted FixedWingSupport `fuelPoints` without letting merge defaults
 * supply phantom points:
 * - Explicit finite non-negative `savedState.fuelPoints` (including `0`) wins verbatim.
 * - Legacy FWS drafts without `fuelPoints` encoded fighter-rate `fuelTons`; recover
 *   exact points via `calculateFuelPoints` and the draft's recorded engine type.
 * - Missing fuel fields or missing recorded engine resolve to `0`, never `defaultState`.
 */
function resolveRestoredFwsFuelPoints(
  savedState: Partial<AerospaceState>,
): number {
  if (isNonNegativeFiniteNumber(savedState.fuelPoints)) {
    return savedState.fuelPoints;
  }
  if (
    !isNonNegativeFiniteNumber(savedState.fuelTons) ||
    savedState.fuelTons === 0
  ) {
    return 0;
  }
  const recordedEngine = resolveRecordedAerospaceEngineType(savedState);
  if (recordedEngine === undefined) {
    return 0;
  }
  const recovered = calculateFuelPoints(savedState.fuelTons, recordedEngine);
  return isNonNegativeFiniteNumber(recovered) ? recovered : 0;
}

export function mergeAerospaceDraftState(
  defaultState: AerospaceState,
  savedState: Partial<AerospaceState>,
  id: string,
): AerospaceState {
  const merged: AerospaceState = {
    ...defaultState,
    ...savedState,
    id,
  };
  if (merged.isFixedWingSupport !== true) {
    return merged;
  }
  return {
    ...merged,
    fuelTons: isNonNegativeFiniteNumber(savedState.fuelTons)
      ? savedState.fuelTons
      : 0,
    fuelPoints: resolveRestoredFwsFuelPoints(savedState),
  };
}

const aerospaceRegistry = createStoreRegistry<
  AerospaceStore,
  AerospaceState,
  CreateAerospaceOptions
>({
  storageKeyPrefix: DRAFT_PREFIX.aerospace,
  registryName: 'AerospaceStoreRegistry',
  createStore: createAerospaceStore,
  createNewStore: createNewAerospaceStore,
  createDefaultState: (options, id) =>
    createDefaultAerospaceState({ ...options, id }),
  mergeState: mergeAerospaceDraftState,
});

export function getAerospaceStore(
  aerospaceId: string,
): StoreApi<AerospaceStore> | undefined {
  return aerospaceRegistry.get(aerospaceId);
}

export function createAndRegisterAerospace(
  options: CreateAerospaceOptions,
): StoreApi<AerospaceStore> {
  return aerospaceRegistry.createAndRegister(options);
}

export function registerAerospaceStore(store: StoreApi<AerospaceStore>): void {
  aerospaceRegistry.register(store);
}

export function hydrateOrCreateAerospace(
  aerospaceId: string,
  fallbackOptions: CreateAerospaceOptions,
): StoreApi<AerospaceStore> {
  return aerospaceRegistry.hydrateOrCreate(aerospaceId, fallbackOptions);
}

export function unregisterAerospaceStore(aerospaceId: string): boolean {
  return aerospaceRegistry.unregister(aerospaceId);
}

export function clearAllAerospaceStores(clearStorage = false): void {
  aerospaceRegistry.clearAll(clearStorage);
}

export function createAerospaceFromFullState(
  state: AerospaceState,
): StoreApi<AerospaceStore> {
  const validId = aerospaceRegistry.ensureValidId(
    state.id,
    'createAerospaceFromFullState',
  );

  const existing = aerospaceRegistry.get(validId);
  if (existing) {
    logger.warn(
      `Aerospace store ${validId} already exists, returning existing`,
    );
    return existing;
  }

  const store = createAerospaceStore({
    ...state,
    id: validId,
  });
  aerospaceRegistry.register(store);
  store.setState({ lastModifiedAt: Date.now() });
  return store;
}
