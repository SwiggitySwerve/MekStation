import React from 'react';

import { useEquipmentRegistry } from '@/hooks/useEquipmentRegistry';

import { CustomizerLoadingSkeleton } from '../CustomizerLoadingSkeleton';

/**
 * Holds an editor back until the equipment lists are registered. The lists are
 * part of the app's code, so this asks the server for nothing and lasts a
 * moment. A catalog that is not whole goes to the editor's error boundary.
 */
export function CustomizerCatalogBoundary({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  const { isReady, error } = useEquipmentRegistry();
  if (error) throw error;
  return isReady ? (
    <>{children}</>
  ) : (
    <CustomizerLoadingSkeleton label="Loading unit" />
  );
}
