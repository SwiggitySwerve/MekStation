/**
 * PreviewTabForType — Preview tab dispatcher
 *
 * Resolves the Preview component for the active `UnitType` through the
 * customizer type descriptor registry. Mech types resolve the mech `PreviewTab`;
 * each non-mech type resolves its per-type preview component.
 *
 * Mech preview hooks need the mech `UnitStoreProvider`; capital ship previews
 * read the frozen view from `CapitalShipViewContext` or the active tab.
 */

import React from 'react';

import { UnitType } from '@/types/unit/BattleMechInterfaces';

import {
  type DispatchedPreviewProps,
  getCustomizerDescriptor,
} from '../shared/customizerTypeRegistry';

// =============================================================================
// Types
// =============================================================================

export interface PreviewTabForTypeProps extends DispatchedPreviewProps {
  /** The unit type that controls which preview component is rendered. */
  unitType: UnitType;
}

// =============================================================================
// Component
// =============================================================================

/**
 * Renders the Preview component the descriptor registry maps to `unitType`.
 */
export function PreviewTabForType({
  unitType,
  _readOnly = false,
  className = '',
}: PreviewTabForTypeProps): React.ReactElement {
  const { PreviewComponent } = getCustomizerDescriptor(unitType);
  return <PreviewComponent _readOnly={_readOnly} className={className} />;
}
