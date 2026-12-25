/**
 * ProtoMech Store Registry
 *
 * Manages all active ProtoMech store instances.
 * Parallels vehicleStoreRegistry.ts for Combat Vehicles.
 */

import { StoreApi } from 'zustand';

import { DRAFT_PREFIX } from '@/services/persistence/customizerDraftKeys';
import {
  ProtoMechStore,
  ProtoMechState,
  createDefaultProtoMechState,
  CreateProtoMechOptions,
} from '@/unit-editor/protoMechState';
import {
  getProtoWeightClass,
  readSavedProtoChassis,
} from '@/utils/construction/protomech';
import { logger } from '@/utils/logger';

import {
  createProtoMechStore,
  createNewProtoMechStore,
} from './useProtoMechStore';
import { createStoreRegistry } from './utils/createStoreRegistry';

const protoMechRegistry = createStoreRegistry<
  ProtoMechStore,
  ProtoMechState,
  CreateProtoMechOptions
>({
  storageKeyPrefix: DRAFT_PREFIX.protoMech,
  registryName: 'ProtoMechStoreRegistry',
  createStore: createProtoMechStore,
  createNewStore: createNewProtoMechStore,
  createDefaultState: (options, id) =>
    createDefaultProtoMechState({ ...options, id }),
  getIdFromState: (state) => state.id,
  // A draft saved with the legacy Ultraheavy chassis reads as the biped it was
  // (readSavedProtoChassis); its fingerprints are unchanged by the unitSaveStateAdapters shim.
  // Weight class is derived from tonnage so drafts saved under pre-parity buckets heal on hydration.
  mergeState: (defaultState, savedState, id) => {
    const tonnage = savedState.tonnage ?? defaultState.tonnage;
    return {
      ...defaultState,
      ...savedState,
      weightClass: getProtoWeightClass(tonnage),
      ...(savedState.chassisType === undefined
        ? {}
        : { chassisType: readSavedProtoChassis(savedState.chassisType) }),
      id,
    };
  },
});

export function getProtoMechStore(
  protoMechId: string,
): StoreApi<ProtoMechStore> | undefined {
  return protoMechRegistry.get(protoMechId);
}

export function createAndRegisterProtoMech(
  options: CreateProtoMechOptions,
): StoreApi<ProtoMechStore> {
  return protoMechRegistry.createAndRegister(options);
}

export function registerProtoMechStore(store: StoreApi<ProtoMechStore>): void {
  protoMechRegistry.register(store);
}

export function hydrateOrCreateProtoMech(
  protoMechId: string,
  fallbackOptions: CreateProtoMechOptions,
): StoreApi<ProtoMechStore> {
  return protoMechRegistry.hydrateOrCreate(protoMechId, fallbackOptions);
}

export function unregisterProtoMechStore(protoMechId: string): boolean {
  return protoMechRegistry.unregister(protoMechId);
}

export function clearAllProtoMechStores(clearStorage = false): void {
  protoMechRegistry.clearAll(clearStorage);
}

export function createProtoMechFromFullState(
  state: ProtoMechState,
): StoreApi<ProtoMechStore> {
  const validId = protoMechRegistry.ensureValidId(
    state.id,
    'createProtoMechFromFullState',
  );

  const existing = protoMechRegistry.get(validId);
  if (existing) {
    logger.warn(
      `ProtoMech store ${validId} already exists, returning existing`,
    );
    return existing;
  }

  const store = createProtoMechStore({
    ...state,
    id: validId,
  });
  protoMechRegistry.register(store);
  store.setState({ lastModifiedAt: Date.now() });
  return store;
}
