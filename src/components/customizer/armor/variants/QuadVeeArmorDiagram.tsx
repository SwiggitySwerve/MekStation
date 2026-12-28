import React, { useState } from 'react';

import {
  QuadVeeMode,
  QUADVEE_MODES,
} from '@/types/construction/MechConfigurationSystem';

import {
  QUAD_ARMOR_LOCATIONS,
  type VariantArmorDiagramProps,
} from '../shared/ArmorVariantRenderHelpers';
import { QUAD_SILHOUETTE } from '../shared/MechSilhouette';
import { SilhouetteArmorDiagram } from '../shared/SilhouetteArmorDiagram';
import { QUAD_LOCATION_KEY } from './QuadArmorDiagram';

export function QuadVeeArmorDiagram(
  props: VariantArmorDiagramProps,
): React.ReactElement {
  const [currentMode, setCurrentMode] = useState<QuadVeeMode>(QuadVeeMode.MECH);

  return (
    <SilhouetteArmorDiagram
      {...props}
      title="QuadVee Armor Allocation"
      silhouette={QUAD_SILHOUETTE}
      locations={QUAD_ARMOR_LOCATIONS}
      locationKey={QUAD_LOCATION_KEY}
    >
      <div className="mb-4 flex justify-center">
        <div className="bg-surface-raised rounded-control inline-flex gap-1 p-1">
          {QUADVEE_MODES.map((modeDefinition) => (
            <button
              key={modeDefinition.mode}
              onClick={() => setCurrentMode(modeDefinition.mode)}
              className={`rounded-control px-4 py-2 text-sm font-normal transition-colors ${
                currentMode === modeDefinition.mode
                  ? 'bg-accent text-on-accent'
                  : 'text-text-theme-secondary hover:bg-surface-base hover:text-white'
              }`}
              title={modeDefinition.description}
            >
              {modeDefinition.displayName}
            </button>
          ))}
        </div>
      </div>

      <p className="text-text-theme-secondary mb-3 text-center text-xs">
        {currentMode === QuadVeeMode.MECH
          ? 'Mech Mode: Standard quad mech movement'
          : 'Vehicle Mode: Tracked vehicle movement'}
      </p>
    </SilhouetteArmorDiagram>
  );
}
