/**
 * OverviewTabForType — Overview tab dispatcher
 *
 * Resolves the Overview component for the active `UnitType` through the
 * customizer type descriptor registry — the single source of truth shared with
 * the router and the other `*ForType` dispatchers. The mech editor reads the
 * unit store provider; capital ship overviews read the frozen view context.
 */

import React from 'react';

import {
  type DispatchedOverviewProps,
  getCustomizerDescriptor,
} from '../shared/customizerTypeRegistry';

// =============================================================================
// Types
// =============================================================================

export type OverviewTabForTypeProps = DispatchedOverviewProps;

// =============================================================================
// Component
// =============================================================================

/**
 * Renders the Overview component the descriptor registry maps to `unitType`.
 */
export function OverviewTabForType({
  unitType,
  readOnly = false,
  className = '',
}: OverviewTabForTypeProps): React.ReactElement {
  const { OverviewComponent } = getCustomizerDescriptor(unitType);
  return (
    <OverviewComponent
      unitType={unitType}
      readOnly={readOnly}
      className={className}
    />
  );
}
