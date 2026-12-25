import type { LocationArmorData } from '@/types/construction/LocationArmorData';

import { lightenColor, SELECTED_COLOR } from '@/utils/armor/armorColors';

import type { ResolvedPosition } from '../shared/layout';

import { getArmorFaceStatus } from '../shared/armorFaceStatus';
import { getArmorValues } from '../shared/ArmorVariantRenderHelpers';

export interface NeonArmorValues {
  current: number;
  maximum: number;
  rear: number;
  rearMaximum: number;
  frontPercent: number;
  rearPercent: number;
  frontColor: string;
  rearColor: string;
}

export interface NeonGeometry {
  frontSectionHeight: number;
  frontCenterY: number;
  rearCenterY: number;
  dividerY: number;
  frontRingRadius: number;
  rearRingRadius: number;
}

export interface NeonColors {
  frontColor: string;
  rearColor: string;
  glowColor: string;
  fillOpacity: number;
  frontRingColor: string;
  rearRingColor: string;
}

export function resolveNeonArmorValues(
  data: LocationArmorData | undefined,
  showRear: boolean,
): NeonArmorValues {
  const values = getArmorValues(data);

  return { ...values, ...getArmorFaceStatus({ ...values, showRear }) };
}

export function resolveNeonColors(
  values: Pick<NeonArmorValues, 'frontColor' | 'rearColor'>,
  isSelected: boolean,
  isHovered: boolean,
): NeonColors {
  const frontColor = isSelected ? SELECTED_COLOR : values.frontColor;
  const rearColor = isSelected ? SELECTED_COLOR : values.rearColor;
  const glowColor = isHovered ? lightenColor(frontColor, 0.2) : frontColor;

  return {
    frontColor,
    rearColor,
    glowColor,
    fillOpacity: isHovered ? 0.4 : 0.25,
    frontRingColor: glowColor,
    rearRingColor: isHovered ? lightenColor(rearColor, 0.2) : rearColor,
  };
}

export function resolveNeonGeometry(
  position: ResolvedPosition,
  showRear: boolean,
): NeonGeometry {
  const frontSectionHeight = showRear ? position.height * 0.6 : position.height;
  const rearSectionHeight = showRear ? position.height * 0.4 : 0;
  const dividerY = position.y + frontSectionHeight;

  return {
    frontSectionHeight,
    frontCenterY: position.y + frontSectionHeight / 2,
    rearCenterY: dividerY + rearSectionHeight / 2,
    dividerY,
    frontRingRadius: showRear
      ? Math.min(position.width, frontSectionHeight) * 0.3
      : Math.min(position.width, position.height) * 0.35,
    rearRingRadius: showRear
      ? Math.min(position.width, rearSectionHeight) * 0.35
      : 0,
  };
}

export function getFrameFilter(
  isHovered: boolean,
  isSelected: boolean,
): string {
  return isHovered || isSelected ? 'url(#armor-neon-glow)' : 'url(#armor-glow)';
}
