import React from 'react';

import { darkenColor } from '@/utils/armor/armorColors';

import type { LocationContentProps } from './LocationTypes';

import { getArmorFaceStatus } from './armorFaceStatus';
import { NumberBadge } from './LocationRenderer';

type ArmorPosition = LocationContentProps['pos'];

/** Distance from the rear section's top to the baseline of its label. */
const REAR_LABEL_BASELINE = 10;

function getPremiumSections(
  pos: ArmorPosition,
  showRear: boolean,
): {
  frontSectionHeight: number;
  rearSectionHeight: number;
  dividerY: number;
  frontCenterY: number;
  rearCenterY: number;
} {
  const frontSectionHeight = showRear ? pos.height * 0.58 : pos.height;
  const rearSectionHeight = showRear ? pos.height * 0.42 : 0;
  const dividerY = pos.y + frontSectionHeight;

  return {
    frontSectionHeight,
    rearSectionHeight,
    dividerY,
    frontCenterY: pos.y + frontSectionHeight / 2,
    // Between the foot of the "REAR" label and that of the plate.
    rearCenterY: dividerY + (REAR_LABEL_BASELINE + rearSectionHeight) / 2,
  };
}

/** Distance from a plate's top to the baseline of its label. */
const LABEL_BASELINE = 12;

/**
 * Place and size of the front number. A plate too short for the usual badge
 * under its label (the head of a quad or tripod) gets a smaller, lower one.
 */
function getFrontBadge(
  pos: ArmorPosition,
  showRear: boolean,
  frontCenterY: number,
): { y: number; size: number } {
  if (showRear) return { y: frontCenterY + 2, size: pos.width < 50 ? 18 : 22 };
  if (pos.height <= 50)
    return { y: pos.y + (LABEL_BASELINE + pos.height) / 2, size: 22 };
  return { y: frontCenterY + 2, size: pos.width < 50 ? 20 : 28 };
}

export function PremiumLocationContent({
  pos,
  data,
  showRear,
  label,
  isSelected,
  isHovered,
}: LocationContentProps): React.ReactElement {
  const { current, maximum, rear = 0 } = data;
  const center = { x: pos.x + pos.width / 2, y: pos.y + pos.height / 2 };
  const { frontPercent, rearPercent, frontColor, rearColor } =
    getArmorFaceStatus({ current, maximum, rear, showRear });
  const liftOffset = isHovered ? -2 : 0;
  const {
    frontSectionHeight,
    rearSectionHeight,
    dividerY,
    frontCenterY,
    rearCenterY,
  } = getPremiumSections(pos, showRear);
  const frontBadge = getFrontBadge(pos, showRear, frontCenterY);

  return (
    <>
      <g
        transform={`translate(0, ${liftOffset})`}
        style={{
          filter: isHovered ? 'url(#armor-lift-shadow)' : undefined,
          transition: 'transform 0.15s ease-out',
        }}
      >
        <rect
          x={pos.x}
          y={pos.y}
          width={pos.width}
          height={frontSectionHeight}
          rx={8}
          fill={darkenColor(frontColor, 0.3)}
          stroke={isSelected ? '#60a5fa' : darkenColor(frontColor, 0.1)}
          strokeWidth={isSelected ? 2 : 1}
          className="transition-colors duration-150"
        />
        <rect
          x={pos.x}
          y={pos.y}
          width={pos.width}
          height={frontSectionHeight}
          rx={8}
          fill="url(#armor-metallic)"
          opacity={0.6}
        />
        <rect
          x={pos.x + 2}
          y={pos.y + 2}
          width={pos.width - 4}
          height={frontSectionHeight * 0.12}
          rx={6}
          fill="white"
          opacity={0.1}
        />
        <rect
          x={pos.x}
          y={pos.y + frontSectionHeight * (1 - frontPercent / 100)}
          width={pos.width}
          height={frontSectionHeight * (frontPercent / 100)}
          rx={8}
          data-armor-fill={label + '-front'}
          data-armor-fill-ratio={frontPercent / 100}
          data-armor-fill-section="front"
          fill={frontColor}
          opacity={0.4}
          className="transition-all duration-300"
        />
        <text
          x={center.x}
          y={pos.y + LABEL_BASELINE}
          textAnchor="middle"
          fontSize={showRear ? '7' : '9'}
          fill="rgba(255,255,255,0.8)"
          fontWeight="600"
          letterSpacing="0.5"
        >
          {showRear ? `${label} FRONT` : label}
        </text>
        <NumberBadge
          x={center.x}
          y={frontBadge.y}
          value={current}
          color={frontColor}
          size={frontBadge.size}
        />
      </g>

      {showRear && (
        <>
          <line
            x1={pos.x + 4}
            y1={dividerY}
            x2={pos.x + pos.width - 4}
            y2={dividerY}
            stroke="#475569"
            strokeWidth={1}
            strokeDasharray="3 2"
          />
          <rect
            x={pos.x}
            y={dividerY}
            width={pos.width}
            height={rearSectionHeight}
            rx={8}
            fill={darkenColor(rearColor, 0.3)}
            stroke={darkenColor(rearColor, 0.1)}
            strokeWidth={1}
            className="transition-colors duration-150"
          />
          <rect
            x={pos.x}
            y={dividerY}
            width={pos.width}
            height={rearSectionHeight}
            rx={8}
            fill="url(#armor-metallic)"
            opacity={0.4}
          />
          <rect
            x={pos.x}
            y={dividerY + rearSectionHeight * (1 - rearPercent / 100)}
            width={pos.width}
            height={rearSectionHeight * (rearPercent / 100)}
            rx={8}
            data-armor-fill={label + '-rear'}
            data-armor-fill-ratio={rearPercent / 100}
            data-armor-fill-section="rear"
            fill={rearColor}
            opacity={0.4}
            className="transition-all duration-300"
          />
          <text
            x={center.x}
            y={dividerY + REAR_LABEL_BASELINE}
            textAnchor="middle"
            fontSize="7"
            fill="rgba(255,255,255,0.7)"
            fontWeight="500"
          >
            REAR
          </text>
          <NumberBadge
            x={center.x}
            y={rearCenterY}
            value={rear}
            color={rearColor}
            size={pos.width < 50 ? 14 : 18}
          />
        </>
      )}
    </>
  );
}
