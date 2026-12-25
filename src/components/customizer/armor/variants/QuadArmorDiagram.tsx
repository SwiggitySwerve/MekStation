import React from 'react';

import {
  QUAD_ARMOR_LOCATIONS,
  type VariantArmorDiagramProps,
} from '../shared/ArmorVariantRenderHelpers';
import { QUAD_SILHOUETTE } from '../shared/MechSilhouette';
import { SilhouetteArmorDiagram } from '../shared/SilhouetteArmorDiagram';

export const QUAD_LOCATION_KEY = [
  'FLL = Front Left Leg',
  'FRL = Front Right Leg',
  'RLL = Rear Left Leg',
  'RRL = Rear Right Leg',
];

export function QuadArmorDiagram(
  props: VariantArmorDiagramProps,
): React.ReactElement {
  return (
    <SilhouetteArmorDiagram
      {...props}
      title="Quad Armor Allocation"
      silhouette={QUAD_SILHOUETTE}
      locations={QUAD_ARMOR_LOCATIONS}
      locationKey={QUAD_LOCATION_KEY}
    />
  );
}
