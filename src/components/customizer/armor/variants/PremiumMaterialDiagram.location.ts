import { MechLocation } from '@/types/construction';
import { getLocationAbbreviation } from '@/types/construction/MechConfigurationSystem';

import type { ResolvedPosition } from '../shared/layout';

import { getArmorFaceStatus } from '../shared/armorFaceStatus';
import {
  getArmorValues,
  type ArmorLocationRenderState,
} from '../shared/ArmorVariantRenderHelpers';
import { hasTorsoRear } from '../shared/MechSilhouette';

interface ArmorValues {
  front: number;
  frontMax: number;
  rear: number;
  rearMax: number;
}

interface CornerRivetPoint {
  x: number;
  y: number;
}

export interface PremiumLocationModel extends ArmorValues {
  location: MechLocation;
  position: ResolvedPosition;
  showRear: boolean;
  isHead: boolean;
  isSelected: boolean;
  isHovered: boolean;
  frontLabel: string;
  rearLabel: string;
  frontPercent: number;
  rearPercent: number;
  frontColor: string;
  rearColor: string;
  liftOffset: number;
  frontSectionHeight: number;
  rearSectionHeight: number;
  dividerY: number;
  center: ResolvedPosition['center'];
  frontCenterY: number;
  rearCenterY: number;
  frontLabelY: number;
  frontLabelFontSize: string;
  frontBadgeSize: number;
  cornerRivetPoints: CornerRivetPoint[];
  rearBadgeSize: number;
}

function getFrontLabelY(
  position: ResolvedPosition,
  isHead: boolean,
  showRear: boolean,
): number {
  if (isHead) {
    return position.y + 9;
  }

  return position.y + (showRear ? 10 : 12);
}

function getFrontLabelFontSize(isHead: boolean, showRear: boolean): string {
  if (isHead) {
    return '7';
  }

  return showRear ? '8' : '10';
}

function getFrontBadgeSize(
  position: ResolvedPosition,
  isHead: boolean,
  showRear: boolean,
): number {
  if (isHead) {
    return 14;
  }

  if (showRear) {
    return position.width < 50 ? 18 : 22;
  }

  return position.width < 50 ? 20 : 28;
}

function getCornerRivetPoints(
  position: ResolvedPosition,
  frontSectionHeight: number,
  showRear: boolean,
): CornerRivetPoint[] {
  if (position.width <= 40 || showRear) {
    return [];
  }

  return [
    { x: position.x + 8, y: position.y + 8 },
    { x: position.x + position.width - 8, y: position.y + 8 },
    { x: position.x + 8, y: position.y + frontSectionHeight - 8 },
    {
      x: position.x + position.width - 8,
      y: position.y + frontSectionHeight - 8,
    },
  ];
}

export function buildPremiumLocationModel({
  location,
  position,
  data,
  isSelected,
  isHovered,
}: ArmorLocationRenderState): PremiumLocationModel {
  const label = getLocationAbbreviation(location);
  const showRear = hasTorsoRear(location);
  const isHead = location === MechLocation.HEAD;
  const {
    current: front,
    maximum: frontMax,
    rear,
    rearMaximum: rearMax,
  } = getArmorValues(data);
  const armorValues = { front, frontMax, rear, rearMax };

  const frontSectionHeight = showRear ? position.height * 0.6 : position.height;
  const rearSectionHeight = showRear ? position.height * 0.4 : 0;
  const dividerY = position.y + frontSectionHeight;
  const status = getArmorFaceStatus({
    current: armorValues.front,
    maximum: armorValues.frontMax,
    rear: armorValues.rear,
    showRear,
  });

  return {
    ...armorValues,
    location,
    position,
    showRear,
    isHead,
    isSelected,
    isHovered,
    frontLabel: showRear ? `${label}-F` : label,
    rearLabel: 'R',
    frontPercent: status.frontPercent,
    rearPercent: status.rearPercent,
    frontColor: isSelected ? '#3b82f6' : status.frontColor,
    rearColor: isSelected ? '#2563eb' : status.rearColor,
    liftOffset: isHovered ? -2 : 0,
    frontSectionHeight,
    rearSectionHeight,
    dividerY,
    center: position.center,
    frontCenterY: position.y + frontSectionHeight / 2,
    rearCenterY: dividerY + rearSectionHeight / 2,
    frontLabelY: getFrontLabelY(position, isHead, showRear),
    frontLabelFontSize: getFrontLabelFontSize(isHead, showRear),
    frontBadgeSize: getFrontBadgeSize(position, isHead, showRear),
    cornerRivetPoints: getCornerRivetPoints(
      position,
      frontSectionHeight,
      showRear,
    ),
    rearBadgeSize: position.width < 50 ? 16 : 20,
  };
}
