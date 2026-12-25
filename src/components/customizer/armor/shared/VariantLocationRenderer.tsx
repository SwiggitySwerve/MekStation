import React from 'react';

import {
  ArmorDiagramVariant,
  resolveArmorDiagramVariant,
} from '@/stores/useCustomizerSettingsStore';
import { MechLocation } from '@/types/construction';

import type {
  LocationArmorValues,
  LocationContentProps,
} from './LocationTypes';

import { ArmorLocationInteractionGroup } from './ArmorLocationInteractionGroup';
import {
  CleanTechLocationContent,
  NeonLocationContent,
} from './LocationInteraction';
import {
  TacticalLocationContent,
  PremiumLocationContent,
} from './LocationValidation';
import { LocationPosition } from './MechSilhouette';

export type { LocationArmorValues } from './LocationTypes';

const LOCATION_CONTENT: Record<
  ReturnType<typeof resolveArmorDiagramVariant>,
  React.ComponentType<LocationContentProps>
> = {
  'clean-tech': CleanTechLocationContent,
  'neon-operator': NeonLocationContent,
  'tactical-hud': TacticalLocationContent,
  'premium-material': PremiumLocationContent,
};

export interface VariantLocationProps {
  location: MechLocation;
  label: string;
  pos: LocationPosition;
  data: LocationArmorValues;
  showRear: boolean;
  isSelected: boolean;
  isHovered: boolean;
  variant: ArmorDiagramVariant;
  onClick: () => void;
  onHover: (hovered: boolean) => void;
}

export function VariantLocation({
  location,
  label,
  pos,
  data,
  showRear,
  isSelected,
  isHovered,
  variant,
  onClick,
  onHover,
}: VariantLocationProps): React.ReactElement {
  const { current, maximum, rear = 0, rearMaximum = 1 } = data;
  const LocationContent = LOCATION_CONTENT[resolveArmorDiagramVariant(variant)];
  const interactionProps = {
    location,
    current,
    maximum,
    rear,
    rearMaximum,
    showRear,
    isSelected,
    onClick,
    onHover,
  };

  return (
    <ArmorLocationInteractionGroup {...interactionProps}>
      <LocationContent
        pos={pos}
        data={data}
        showRear={showRear}
        label={label}
        isSelected={isSelected}
        isHovered={isHovered}
      />
    </ArmorLocationInteractionGroup>
  );
}
