import React from 'react';

import { darkenColor } from '@/utils/armor/armorColors';

import type { BaseArmorLocationProps } from '../shared/ArmorVariantRenderHelpers';

import { ArmorLocationInteractionGroup } from '../shared/ArmorLocationInteractionGroup';
import { DotIndicator, NumberBadge } from '../shared/LocationRenderer';
import {
  buildPremiumLocationModel,
  type PremiumLocationModel,
} from './PremiumMaterialDiagram.location';

interface PremiumLocationSectionProps {
  model: PremiumLocationModel;
}

function PremiumFrontSection({
  model,
}: PremiumLocationSectionProps): React.ReactElement {
  const pos = model.position;

  return (
    <g
      transform={`translate(0, ${model.liftOffset})`}
      style={{
        filter: model.isHovered ? 'url(#armor-lift-shadow)' : undefined,
        transition: 'transform 0.15s ease-out',
      }}
    >
      <rect
        x={pos.x}
        y={pos.y}
        width={pos.width}
        height={model.frontSectionHeight}
        rx={8}
        ry={8}
        fill="#0b1620"
        stroke={
          model.isSelected ? '#60a5fa' : darkenColor(model.frontColor, 0.1)
        }
        strokeWidth={model.isSelected ? 2 : 1}
        className="transition-colors duration-150"
      />

      <rect
        x={pos.x}
        y={pos.y}
        width={pos.width}
        height={model.frontSectionHeight}
        rx={8}
        fill="url(#armor-metallic)"
        opacity={0.6}
      />

      <rect
        x={pos.x + 2}
        y={pos.y + 2}
        width={pos.width - 4}
        height={model.frontSectionHeight * 0.12}
        rx={6}
        fill="white"
        opacity={0.1}
      />

      <rect
        x={pos.x}
        y={pos.y + model.frontSectionHeight * (1 - model.frontPercent / 100)}
        width={pos.width}
        height={model.frontSectionHeight * (model.frontPercent / 100)}
        data-armor-fill={model.location + '-front'}
        data-armor-fill-ratio={model.frontPercent / 100}
        data-armor-fill-section="front"
        rx={8}
        fill={model.frontColor}
        opacity={0.85}
        className="transition-all duration-300"
      />

      <text
        x={model.center.x}
        y={model.frontLabelY}
        textAnchor="middle"
        fontSize={model.frontLabelFontSize}
        fill="rgba(255,255,255,0.8)"
        fontWeight="600"
        letterSpacing="0.5"
      >
        {model.frontLabel}
      </text>

      <NumberBadge
        x={model.center.x}
        y={model.frontCenterY + (model.isHead ? 1 : 2)}
        value={model.front}
        color={model.frontColor}
        size={model.frontBadgeSize}
      />

      {model.showFrontDots && (
        <DotIndicator
          x={model.center.x}
          y={pos.y + model.frontSectionHeight - 10}
          fillPercent={model.frontPercent}
          color={model.frontColor}
          dots={model.frontDotCount}
          dotSize={model.frontDotSize}
        />
      )}

      {model.cornerRivetPoints.map((point) => (
        <circle
          key={`${point.x}-${point.y}`}
          cx={point.x}
          cy={point.y}
          r={2}
          fill="#64748b"
        />
      ))}
    </g>
  );
}

function PremiumRearSection({
  model,
}: PremiumLocationSectionProps): React.ReactElement {
  const pos = model.position;

  return (
    <>
      <line
        x1={pos.x + 4}
        y1={model.dividerY}
        x2={pos.x + pos.width - 4}
        y2={model.dividerY}
        stroke="#475569"
        strokeWidth={1}
        strokeDasharray="3 2"
      />

      <rect
        x={pos.x}
        y={model.dividerY}
        width={pos.width}
        height={model.rearSectionHeight}
        rx={8}
        fill="#0b1620"
        stroke={
          model.isSelected ? '#60a5fa' : darkenColor(model.rearColor, 0.2)
        }
        strokeWidth={model.isSelected ? 2 : 1}
        className="transition-colors duration-150"
      />

      <rect
        x={pos.x}
        y={model.dividerY}
        width={pos.width}
        height={model.rearSectionHeight}
        rx={8}
        fill="url(#armor-carbon)"
        opacity={0.3}
      />

      <rect
        x={pos.x}
        y={
          model.dividerY +
          model.rearSectionHeight * (1 - model.rearPercent / 100)
        }
        width={pos.width}
        height={model.rearSectionHeight * (model.rearPercent / 100)}
        data-armor-fill={model.location + '-rear'}
        data-armor-fill-ratio={model.rearPercent / 100}
        data-armor-fill-section="rear"
        rx={8}
        fill={model.rearColor}
        opacity={0.85}
        className="transition-all duration-300"
      />

      <text
        x={model.center.x}
        y={model.dividerY + 9}
        textAnchor="middle"
        fontSize="8"
        fill="rgba(255,255,255,0.7)"
        fontWeight="500"
      >
        {model.rearLabel}
      </text>

      <NumberBadge
        x={model.center.x}
        y={model.rearCenterY + 2}
        value={model.rear}
        color={model.rearColor}
        size={model.rearBadgeSize}
      />

      <DotIndicator
        x={model.center.x}
        y={model.dividerY + model.rearSectionHeight - 8}
        fillPercent={model.rearPercent}
        color={model.rearColor}
        dots={4}
        dotSize={3}
      />
    </>
  );
}

function PremiumSelectionOutline({
  model,
}: PremiumLocationSectionProps): React.ReactElement {
  const pos = model.position;

  return (
    <rect
      x={pos.x}
      y={pos.y}
      width={pos.width}
      height={pos.height}
      rx={8}
      fill="none"
      stroke={
        model.isSelected
          ? '#60a5fa'
          : model.isHovered
            ? '#64748b'
            : 'transparent'
      }
      strokeWidth={model.isSelected ? 2 : 1}
      className="transition-colors duration-150"
    />
  );
}

export function PremiumLocation({
  location,
  position,
  data,
  isSelected,
  isHovered,
  onClick,
  onHover,
}: BaseArmorLocationProps): React.ReactElement {
  const model = buildPremiumLocationModel({
    location,
    position,
    data,
    isSelected,
    isHovered,
  });

  return (
    <ArmorLocationInteractionGroup
      location={String(location)}
      current={model.front}
      maximum={model.frontMax}
      rear={model.rear}
      rearMaximum={model.rearMax}
      showRear={model.showRear}
      isSelected={model.isSelected}
      onClick={onClick}
      onHover={onHover}
    >
      <PremiumFrontSection model={model} />
      {model.showRear && <PremiumRearSection model={model} />}
      <PremiumSelectionOutline model={model} />
    </ArmorLocationInteractionGroup>
  );
}
