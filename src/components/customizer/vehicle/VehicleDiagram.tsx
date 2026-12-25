/**
 * VehicleDiagram (compatibility wrapper)
 *
 * Renders {@link VehicleArmorDiagram} for `VehicleCustomizer`'s
 * "Vehicle Overview" sidebar, which imports `<VehicleDiagram />`.
 *
 * @deprecated Import {@link VehicleArmorDiagram} directly.
 */

import React from 'react';

import { VehicleArmorDiagram } from './VehicleArmorDiagram';

interface VehicleDiagramProps {
  className?: string;
  /** Ignored: the diagram is always responsive. */
  compact?: boolean;
}

export function VehicleDiagram({
  className = '',
}: VehicleDiagramProps): React.ReactElement {
  return <VehicleArmorDiagram className={className} />;
}
