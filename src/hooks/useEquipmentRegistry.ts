/**
 * useEquipmentRegistry Hook
 *
 * Provides access to the equipment registry and triggers re-renders
 * when the registry becomes ready.
 */

import { useState, useEffect, useCallback } from 'react';

import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { logger } from '@/utils/logger';

/**
 * Catalog state for readers: `failed` means a load finished with an error and
 * waits for retry(); `loading` covers idle, in-flight and interrupted loads.
 */
export type EquipmentRegistryStatus = 'loading' | 'ready' | 'failed';

/**
 * Return type for useEquipmentRegistry hook
 */
export interface UseEquipmentRegistryResult {
  status: EquipmentRegistryStatus;
  isReady: boolean;
  recheckReady: () => void;
  error: Error | null;
  retry: () => void;
}

/**
 * Hook to track equipment registry initialization
 * Returns isReady and error state owned by EquipmentRegistry.
 */
export function useEquipmentRegistry(): UseEquipmentRegistryResult {
  const [isReady, setIsReady] = useState(() =>
    getEquipmentRegistry().isReady(),
  );
  const [error, setError] = useState<Error | null>(() =>
    getEquipmentRegistry().getError(),
  );
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const registry = getEquipmentRegistry();
    const syncFromRegistry = () => {
      setIsReady(registry.isReady());
      setError(registry.getError());
    };
    const unsubscribe = registry.subscribe(syncFromRegistry);
    syncFromRegistry();
    return unsubscribe;
  }, []);

  useEffect(() => {
    const registry = getEquipmentRegistry();
    if (registry.isReady()) {
      setIsReady(true);
      setError(null);
      return;
    }
    const existingError = registry.getError();
    if (attempt === 0 && existingError) {
      setIsReady(false);
      setError(existingError);
      return;
    }
    let mounted = true;
    void registry
      .initialize()
      .then((outcome) => {
        if (!mounted) return;
        // An interrupted document load is incomplete; a surviving mount retries.
        if (outcome === 'interrupted') {
          setIsReady(false);
          setError(null);
          setAttempt((value) => value + 1);
          return;
        }
        if (outcome === 'ready' && registry.isReady()) {
          setIsReady(true);
          setError(null);
          return;
        }
        const loadError =
          registry.getError() ?? new Error("Can't load equipment catalog data");
        setIsReady(false);
        setError(loadError);
      })
      .catch((cause: unknown) => {
        if (!mounted) return;
        logger.error('Equipment registry initialization failed', cause);
        setIsReady(false);
        setError(cause instanceof Error ? cause : new Error(String(cause)));
      });
    return () => {
      mounted = false;
    };
  }, [attempt]);

  // Force re-check of registry status
  const recheckReady = useCallback(() => {
    const registry = getEquipmentRegistry();
    setIsReady(registry.isReady());
    setError(registry.getError());
  }, []);

  const retry = useCallback(() => {
    setError(null);
    setIsReady(false);
    setAttempt((value) => value + 1);
  }, []);
  const status: EquipmentRegistryStatus = isReady
    ? 'ready'
    : error
      ? 'failed'
      : 'loading';
  return { status, isReady, recheckReady, error, retry };
}
