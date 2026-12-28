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
 * Catalog state for readers: `failed` means a load finished with an error;
 * `loading` covers idle and in-flight loads.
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

  // Force re-check of registry status
  const recheckReady = useCallback(() => {
    const registry = getEquipmentRegistry();
    setIsReady(registry.isReady());
    setError(registry.getError());
  }, []);

  useEffect(() => {
    const unsubscribe = getEquipmentRegistry().subscribe(recheckReady);
    recheckReady();
    return unsubscribe;
  }, [recheckReady]);

  useEffect(() => {
    const registry = getEquipmentRegistry();
    // The sync above already shows a ready or failed registry.
    if (registry.isReady() || registry.getError()) return;
    let mounted = true;
    void registry
      .initialize()
      .then((outcome) => {
        if (!mounted) return;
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
  }, []);

  const status: EquipmentRegistryStatus = isReady
    ? 'ready'
    : error
      ? 'failed'
      : 'loading';
  return { status, isReady, recheckReady, error };
}
