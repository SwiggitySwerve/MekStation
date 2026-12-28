import type { LocationArmorData } from '@/types/construction/LocationArmorData';

import { MechLocation } from '@/types/construction';
import { getLocationAbbreviation } from '@/types/construction/MechConfigurationSystem';
import { darkenColor, SELECTED_COLOR } from '@/utils/armor/armorColors';

import type { ResolvedPosition } from '../shared/layout';

import { getArmorFaceStatus } from '../shared/armorFaceStatus';
import { getArmorValues } from '../shared/ArmorVariantRenderHelpers';
import { hasTorsoRear } from '../shared/MechSilhouette';

interface TacticalLocationViewModelArgs {
  location: MechLocation;
  position: ResolvedPosition;
  data?: LocationArmorData;
  isSelected: boolean;
}

export interface TacticalLocationViewModel {
  location: MechLocation;
  label: string;
  showRear: boolean;
  isHead: boolean;
  pos: ResolvedPosition;
  center: {
    x: number;
    y: number;
  };
  front: number;
  frontMax: number;
  rear: number;
  rearMax: number;
  frontPercent: number;
  rearPercent: number;
  frontColor: string;
  rearColor: string;
  darkFrontFill: string;
  darkRearFill: string;
  frontSectionHeight: number;
  rearSectionHeight: number;
  dividerY: number;
  frontFillHeight: number;
  frontFillY: number;
  rearFillHeight: number;
  rearFillY: number;
}

export function resolveTacticalLocationViewModel({
  location,
  position,
  data,
  isSelected,
}: TacticalLocationViewModelArgs): TacticalLocationViewModel {
  const label = getLocationAbbreviation(location);
  const showRear = hasTorsoRear(location);
  const isHead = location === MechLocation.HEAD;

  const pos = position;
  const { center } = pos;

  const {
    current: front,
    maximum: frontMax,
    rear,
    rearMaximum: rearMax,
  } = getArmorValues(data);

  const status = getArmorFaceStatus({
    current: front,
    maximum: frontMax,
    rear,
    showRear,
  });
  const { frontPercent, rearPercent } = status;
  const frontColor = isSelected ? SELECTED_COLOR : status.frontColor;
  const rearColor = isSelected ? SELECTED_COLOR : status.rearColor;
  const darkFrontFill = darkenColor(frontColor, 0.6);
  const darkRearFill = darkenColor(rearColor, 0.6);

  const frontSectionHeight = showRear ? pos.height * 0.6 : pos.height;
  const rearSectionHeight = showRear ? pos.height * 0.4 : 0;
  const dividerY = pos.y + frontSectionHeight;

  const frontFillHeight = frontSectionHeight * (frontPercent / 100);
  const frontFillY = pos.y + frontSectionHeight - frontFillHeight;
  const rearFillHeight = rearSectionHeight * (rearPercent / 100);
  const rearFillY = dividerY + rearSectionHeight - rearFillHeight;

  return {
    location,
    label,
    showRear,
    isHead,
    pos,
    center,
    front,
    frontMax,
    rear,
    rearMax,
    frontPercent,
    rearPercent,
    frontColor,
    rearColor,
    darkFrontFill,
    darkRearFill,
    frontSectionHeight,
    rearSectionHeight,
    dividerY,
    frontFillHeight,
    frontFillY,
    rearFillHeight,
    rearFillY,
  };
}
