import React, { useState } from 'react';

import type { MechLocation } from '@/types/construction';

import { SchematicDiagram } from '@/components/armor/schematic';
import { ArmorDiagramSettings } from '@/components/customizer/armor/ArmorDiagramSettings';
import {
  useCustomizerSettingsStore,
  type ArmorDiagramMode,
} from '@/stores/useCustomizerSettingsStore';
import { SAMPLE_BIPED_ARMOR_DATA } from '@/utils/armor/armorDataRegistry';

import { ChoiceTile } from './SettingsShared';

const MODES: readonly { mode: ArmorDiagramMode; label: string }[] = [
  { mode: 'schematic', label: 'Schematic' },
  { mode: 'silhouette', label: 'Silhouette' },
];

export function CustomizerSettings(): React.ReactElement {
  const armorDiagramMode = useCustomizerSettingsStore(
    (s) => s.armorDiagramMode,
  );
  const setArmorDiagramMode = useCustomizerSettingsStore(
    (s) => s.setArmorDiagramMode,
  );
  const [selected, setSelected] = useState<MechLocation | null>(null);

  return (
    <>
      <div>
        <div className="text-text-theme-primary mb-2 text-sm font-medium">
          Armor Diagram
        </div>
        <div className="flex flex-wrap gap-2">
          {MODES.map(({ mode, label }) => (
            <ChoiceTile
              key={mode}
              label={label}
              selected={armorDiagramMode === mode}
              onSelect={() => setArmorDiagramMode(mode)}
            />
          ))}
        </div>
      </div>

      {armorDiagramMode === 'silhouette' ? (
        <div className="max-w-2xl">
          <div className="text-text-theme-primary mb-2 text-sm font-medium">
            Silhouette Style
          </div>
          <ArmorDiagramSettings />
        </div>
      ) : (
        <div className="max-w-md">
          <SchematicDiagram
            armorData={SAMPLE_BIPED_ARMOR_DATA}
            selectedLocation={selected}
            onLocationClick={(location) =>
              setSelected((prev) => (prev === location ? null : location))
            }
          />
        </div>
      )}
    </>
  );
}
