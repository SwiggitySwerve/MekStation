/**
 * Armor Diagram Preview Component
 *
 * Shows a preview of armor diagram designs with sample data.
 * Used in settings page to let users see design variants before selecting.
 */

import React, { useState, useMemo } from 'react';

import type { MechConfigType } from '@/types/construction/MechConfigType';

import {
  ArmorDiagramVariant,
  resolveArmorDiagramVariant,
} from '@/stores/useCustomizerSettingsStore';
import { MechLocation } from '@/types/construction';
import { getSampleArmorData } from '@/utils/armor/armorDataRegistry';

import {
  VARIANT_NAMES,
  VARIANT_DESCRIPTIONS,
  VARIANT_IDS,
} from './shared/VariantConstants';
import {
  CleanTechDiagram,
  NeonOperatorDiagram,
  TacticalHUDDiagram,
  PremiumMaterialDiagram,
  MegaMekDiagram,
} from './variants';

/**
 * Variant metadata
 * Note: These are independent visual styles for the armor diagram only,
 * not related to the global UI Theme setting.
 */
export const DIAGRAM_VARIANT_INFO: Record<
  ArmorDiagramVariant,
  { name: string; description: string; features: string[] }
> = {
  [VARIANT_IDS.STANDARD]: {
    name: VARIANT_NAMES[VARIANT_IDS.STANDARD],
    description: VARIANT_DESCRIPTIONS[VARIANT_IDS.STANDARD],
    features: [
      'Realistic mech silhouette',
      'Bottom-up capacity fills',
      'Plain bold numbers',
      'Stacked front/rear',
    ],
  },
  [VARIANT_IDS.GLOW]: {
    name: VARIANT_NAMES[VARIANT_IDS.GLOW],
    description: VARIANT_DESCRIPTIONS[VARIANT_IDS.GLOW],
    features: [
      'Wireframe outline',
      'Glowing edge effects',
      'Progress ring indicators',
      'Stacked front/rear',
    ],
  },
  [VARIANT_IDS.HUD]: {
    name: VARIANT_NAMES[VARIANT_IDS.HUD],
    description: VARIANT_DESCRIPTIONS[VARIANT_IDS.HUD],
    features: [
      'Geometric shapes',
      'LED number display',
      'Scanline capacity fill',
      'Stacked front/rear',
    ],
  },
  [VARIANT_IDS.CHROMATIC]: {
    name: VARIANT_NAMES[VARIANT_IDS.CHROMATIC],
    description: VARIANT_DESCRIPTIONS[VARIANT_IDS.CHROMATIC],
    features: [
      'Realistic contour',
      'Beveled capacity fills',
      'Circular badges',
      'Stacked front/rear',
    ],
  },
  [VARIANT_IDS.MEGAMEK]: {
    name: VARIANT_NAMES[VARIANT_IDS.MEGAMEK],
    description: VARIANT_DESCRIPTIONS[VARIANT_IDS.MEGAMEK],
    features: [
      'Classic beige/cream palette',
      'Layered shadow/fill/outline',
      'PDF record sheet proportions',
      'Dark text on light fills',
    ],
  },
};

interface ArmorDiagramPreviewProps {
  /** The variant to preview */
  variant: ArmorDiagramVariant;
  /** Optional: mech configuration type for preview */
  mechConfigType?: MechConfigType;
  /** Optional: compact mode (smaller size) */
  compact?: boolean;
  /** Optional: show variant label */
  showLabel?: boolean;
  /** Optional: onClick handler for selection */
  onClick?: () => void;
  /** Optional: is this variant selected */
  isSelected?: boolean;
  /** Optional: additional className */
  className?: string;
}

/**
 * Single diagram preview with sample data
 */
export function ArmorDiagramPreview({
  variant,
  mechConfigType = 'biped',
  compact = false,
  showLabel = false,
  onClick,
  isSelected = false,
  className = '',
}: ArmorDiagramPreviewProps): React.ReactElement {
  const [selectedLocation, setSelectedLocation] = useState<MechLocation | null>(
    null,
  );

  const handleLocationClick = (location: MechLocation) => {
    setSelectedLocation((prev) => (prev === location ? null : location));
  };

  // Get sample armor data for the mech configuration type
  const armorData = useMemo(
    () => getSampleArmorData(mechConfigType),
    [mechConfigType],
  );

  // Common props for all diagrams
  const diagramProps = {
    armorData,
    selectedLocation,
    unallocatedPoints: 12,
    onLocationClick: handleLocationClick,
    className: compact ? 'transform scale-90 origin-top' : '',
    mechConfigType,
  };

  const effectiveVariant = resolveArmorDiagramVariant(variant);

  const renderDiagram = () => {
    switch (effectiveVariant) {
      case 'clean-tech':
        return <CleanTechDiagram {...diagramProps} />;
      case 'neon-operator':
        return <NeonOperatorDiagram {...diagramProps} />;
      case 'tactical-hud':
        return <TacticalHUDDiagram {...diagramProps} />;
      case 'premium-material':
        return <PremiumMaterialDiagram {...diagramProps} />;
      case 'megamek':
        return <MegaMekDiagram {...diagramProps} />;
      default:
        return <CleanTechDiagram {...diagramProps} />;
    }
  };

  const info = DIAGRAM_VARIANT_INFO[effectiveVariant];

  return (
    <div
      className={`${className} ${onClick ? 'cursor-pointer' : ''}`}
      data-armor-preview={effectiveVariant}
      data-mech-configuration={mechConfigType}
      onClick={onClick}
    >
      {showLabel && (
        <div className="mb-2">
          <div className="text-sm font-medium text-white">{info.name}</div>
          <div className="text-text-theme-secondary text-xs">
            {info.description}
          </div>
        </div>
      )}
      <div
        className={`overflow-hidden rounded-lg transition-all ${
          isSelected
            ? 'ring-accent ring-offset-surface-deep ring-2 ring-offset-2'
            : onClick
              ? 'hover:ring-offset-surface-deep hover:ring-2 hover:ring-slate-500 hover:ring-offset-2'
              : ''
        }`}
      >
        {renderDiagram()}
      </div>
    </div>
  );
}
