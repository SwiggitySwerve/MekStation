import React from 'react';

import { TRIPOD_LOCATIONS } from '@/types/construction/MechConfigurationSystem';

import type { VariantArmorDiagramProps } from '../shared/ArmorVariantRenderHelpers';

import { TRIPOD_SILHOUETTE } from '../shared/MechSilhouette';
import {
  MECH_LOCATION_KEY,
  SilhouetteArmorDiagram,
} from '../shared/SilhouetteArmorDiagram';

const TRIPOD_LOCATION_KEY = [...MECH_LOCATION_KEY, 'CL = Center Leg'];

export function TripodArmorDiagram(
  props: VariantArmorDiagramProps,
): React.ReactElement {
  return (
    <SilhouetteArmorDiagram
      {...props}
      title="Tripod Armor Allocation"
      silhouette={TRIPOD_SILHOUETTE}
      locations={TRIPOD_LOCATIONS}
      locationKey={TRIPOD_LOCATION_KEY}
      decorationHeight={380}
    />
  );
}
