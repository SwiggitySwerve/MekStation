import React, { useState } from 'react';

import type { LocationArmorData } from '@/types/construction/LocationArmorData';

import { MechLocation } from '@/types/construction';
import {
  LAMMode,
  LAM_CONFIGURATION,
  configurationRegistry,
} from '@/types/construction/MechConfigurationSystem';

import {
  BIPED_ARMOR_LOCATIONS,
  FIGHTER_ARMOR_LOCATIONS,
  type VariantArmorDiagramProps,
} from '../shared/ArmorVariantRenderHelpers';
import {
  REALISTIC_SILHOUETTE,
  FIGHTER_SILHOUETTE,
} from '../shared/MechSilhouette';
import { SilhouetteArmorDiagram } from '../shared/SilhouetteArmorDiagram';

const LAM_MODES: readonly LAMMode[] = [
  LAMMode.MECH,
  LAMMode.AIRMECH,
  LAMMode.FIGHTER,
];

function calculateFighterArmor(
  mechArmorData: LocationArmorData[],
): LocationArmorData[] {
  const armorMapping = configurationRegistry.getFighterArmorMapping(
    LAM_CONFIGURATION.id,
  );

  if (!armorMapping) {
    return [];
  }

  const mechArmorMap = new Map<MechLocation, LocationArmorData>();
  for (const data of mechArmorData) {
    mechArmorMap.set(data.location, data);
  }

  const fighterArmor: Map<MechLocation, LocationArmorData> = new Map();

  for (const fighterLoc of FIGHTER_ARMOR_LOCATIONS) {
    fighterArmor.set(fighterLoc, {
      location: fighterLoc,
      current: 0,
      maximum: 0,
    });
  }

  for (const mechLoc of BIPED_ARMOR_LOCATIONS) {
    const fighterLoc = armorMapping[mechLoc];
    if (!fighterLoc || !FIGHTER_ARMOR_LOCATIONS.includes(fighterLoc)) continue;

    const mechData = mechArmorMap.get(mechLoc);
    if (!mechData) continue;

    const fighterData = fighterArmor.get(fighterLoc)!;

    const totalMechArmor = mechData.current + (mechData.rear ?? 0);
    const totalMechMax = mechData.maximum + (mechData.rearMaximum ?? 0);

    fighterArmor.set(fighterLoc, {
      location: fighterLoc,
      current: fighterData.current + totalMechArmor,
      maximum: fighterData.maximum + totalMechMax,
    });
  }

  return Array.from(fighterArmor.values());
}

interface LamModeSelectorProps {
  currentMode: LAMMode;
  onModeChange: (mode: LAMMode) => void;
}

function LamModeSelector({
  currentMode,
  onModeChange,
}: LamModeSelectorProps): React.ReactElement {
  return (
    <div className="mb-4 flex justify-center">
      <div className="bg-surface-raised rounded-control inline-flex p-1">
        {LAM_MODES.map((mode) => (
          <button
            key={mode}
            onClick={() => onModeChange(mode)}
            className={`rounded-control min-h-8 px-3 py-1 text-sm font-normal transition-colors ${
              currentMode === mode
                ? 'bg-accent text-on-accent'
                : 'text-text-theme-secondary hover:text-white'
            }`}
          >
            {mode}
          </button>
        ))}
      </div>
    </div>
  );
}

const MECH_LOCATION_KEY = [
  'HD = Head',
  'CT = Center Torso',
  'LT/RT = Left/Right Torso',
  'LA/RA = Left/Right Arm',
  'LL/RL = Left/Right Leg',
];

const FIGHTER_LOCATION_KEY = [
  'NOS = Nose',
  'FUS = Fuselage',
  'LW = Left Wing',
  'RW = Right Wing',
  'AFT = Aft',
];

export function LAMArmorDiagram(
  props: VariantArmorDiagramProps,
): React.ReactElement {
  const [currentMode, setCurrentMode] = useState<LAMMode>(LAMMode.MECH);
  const view =
    currentMode === LAMMode.FIGHTER
      ? {
          armorData: calculateFighterArmor(props.armorData),
          silhouette: FIGHTER_SILHOUETTE,
          locations: FIGHTER_ARMOR_LOCATIONS,
          locationKey: FIGHTER_LOCATION_KEY,
          readOnlyText: 'Switch to Mech mode to edit armor values',
        }
      : {
          silhouette: REALISTIC_SILHOUETTE,
          locations: BIPED_ARMOR_LOCATIONS,
          locationKey: MECH_LOCATION_KEY,
        };

  return (
    <SilhouetteArmorDiagram {...props} {...view} title="LAM Armor Allocation">
      <LamModeSelector
        currentMode={currentMode}
        onModeChange={setCurrentMode}
      />

      {currentMode === LAMMode.FIGHTER && (
        <div className="text-text-theme-secondary mb-3 text-center text-xs">
          Fighter mode armor is calculated from Mech mode allocation
        </div>
      )}
    </SilhouetteArmorDiagram>
  );
}
