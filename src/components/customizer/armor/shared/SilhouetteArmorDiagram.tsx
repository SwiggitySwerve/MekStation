import React, { useState } from 'react';

import type { MechLocation } from '@/types/construction';

import { getLocationAbbreviation } from '@/types/construction/MechConfigurationSystem';

import type { VariantArmorDiagramProps } from './ArmorVariantRenderHelpers';

import { ArmorDiagramSvgFrame } from './ArmorDiagramSvgFrame';
import { findArmorData, getArmorValues } from './ArmorVariantRenderHelpers';
import { hasTorsoRear, type SilhouetteConfig } from './MechSilhouette';
import {
  VariantDiagramContainer,
  VariantTargetingReticle,
} from './VariantDiagramChrome';
import { VariantDiagramSvgPrelude } from './VariantDiagramSvgPrelude';
import { VariantLocation } from './VariantLocationRenderer';
import { getVariantStyle, VariantLegend } from './VariantStyles';

interface SilhouetteArmorDiagramProps extends VariantArmorDiagramProps {
  title: string;
  silhouette: SilhouetteConfig;
  locations: readonly MechLocation[];
  /** Lines under the legend that spell out the location abbreviations. */
  locationKey: readonly string[];
  /** Height of the decoration behind the plates, in drawing units. */
  decorationHeight?: number;
  /**
   * Set when the plates cannot be edited: they show no rear armor, take no
   * clicks, and this text replaces the instructions.
   */
  readOnlyText?: string;
  /** Controls between the title and the drawing, such as a mode switch. */
  children?: React.ReactNode;
}

/** Legend entries for the locations every humanoid body shares. */
export const MECH_LOCATION_KEY = [
  'HD = Head',
  'CT = Center Torso',
  'LT/RT = Left/Right Torso',
  'LA/RA = Left/Right Arm',
  'LL/RL = Left/Right Leg',
];

/** The armor diagram of every body shape other than the biped. */
export function SilhouetteArmorDiagram({
  title,
  silhouette,
  locations,
  locationKey,
  decorationHeight,
  readOnlyText,
  children,
  armorData,
  selectedLocation,
  unallocatedPoints,
  onLocationClick,
  className = '',
  variant = 'clean-tech',
}: SilhouetteArmorDiagramProps): React.ReactElement {
  const [hoveredLocation, setHoveredLocation] = useState<MechLocation | null>(
    null,
  );
  const style = getVariantStyle(variant);
  const editable = readOnlyText === undefined;

  return (
    <VariantDiagramContainer style={style} title={title} className={className}>
      {children}

      <ArmorDiagramSvgFrame
        viewBox={silhouette.viewBox}
        className="mx-auto w-full max-w-[300px]"
      >
        <VariantDiagramSvgPrelude variant={variant} height={decorationHeight} />

        {locations.map((loc) => {
          const pos = silhouette.locations[loc];
          if (!pos) return null;

          return (
            <VariantLocation
              key={loc}
              location={loc}
              label={getLocationAbbreviation(loc)}
              pos={pos}
              data={getArmorValues(findArmorData(armorData, loc))}
              showRear={editable && hasTorsoRear(loc)}
              isSelected={selectedLocation === loc}
              isHovered={hoveredLocation === loc}
              variant={variant}
              onClick={() => editable && onLocationClick(loc)}
              onHover={(hovered) => setHoveredLocation(hovered ? loc : null)}
            />
          );
        })}

        <VariantTargetingReticle
          position={hoveredLocation && silhouette.locations[hoveredLocation]}
          visible={style.showTargetingReticle}
        />
      </ArmorDiagramSvgFrame>

      <VariantLegend variant={variant} unallocatedPoints={unallocatedPoints} />

      <div className="border-border-theme-subtle mt-3 border-t pt-3">
        <div className="text-text-theme-secondary grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
          {locationKey.map((line) => (
            <div key={line}>{line}</div>
          ))}
        </div>
      </div>

      <p className={style.instructionsClass}>
        {readOnlyText ?? style.instructionsText}
      </p>
    </VariantDiagramContainer>
  );
}
