import React, { useMemo } from 'react';

import type { ITabletopOverlayProjection } from '@/components/gameplay/HexMapDisplay/Overlays.tabletopAnchor';
import type { ICombatRangeHex } from '@/types/gameplay';
import type { IUnitGameState } from '@/types/gameplay/GameSessionInterfaces';
import type {
  IHexCoordinate,
  IHexGrid,
} from '@/types/gameplay/HexGridInterfaces';
import type { IOccupiedLineOfSightContext } from '@/utils/gameplay/lineOfSight.occupied';
import type {
  LOSClassification,
  LOSOverlayState,
} from '@/utils/overlays/losClassifier';

import {
  OverlayUpright,
  overlayHexCenter,
  overlayMidpoint,
  useOverlayTabletopProjection,
} from '@/components/gameplay/HexMapDisplay/Overlays.tabletopAnchor';
import { usePrefersReducedMotion } from '@/hooks/useReducedMotion';
import { hexEquals } from '@/utils/gameplay/hexMath';
import { losOptionsForEndpoints } from '@/utils/gameplay/lineOfSight.occupied';
import { classifyLOS } from '@/utils/overlays/losClassifier';

import { BlockerAnnotation } from './LineOfSightOverlay.annotations';
import {
  combatProjectionDataAttributes,
  combatProjectionSummary,
} from './LineOfSightOverlay.combatProjection';

const LOS_FADE_DURATION_MS = 180;

export interface LineOfSightOverlayProps {
  readonly origin: IHexCoordinate | null;
  readonly target: IHexCoordinate | null;
  readonly grid: IHexGrid | null;
  readonly enabled?: boolean;
  readonly fromElevation?: number;
  readonly toElevation?: number;
  readonly optionalRules?: readonly string[];
  /**
   * Shared occupied LOS context for the board (grounded DropShip footprints
   * the viewer may know). When present it replaces `grid` and carries the
   * optional rules; the observer and target ids are excluded per
   * `LosEffects.java:1536-1541` at MegaMek 48fcb2f64a1b.
   */
  readonly losContext?: IOccupiedLineOfSightContext | null;
  readonly losUnits?: Readonly<Record<string, IUnitGameState>>;
  readonly observerUnitId?: string;
  readonly targetUnitId?: string;
  readonly combatProjection?: ICombatRangeHex;
  readonly testId?: string;
}

interface LOSStyle {
  readonly stroke: string;
  readonly dash?: string;
}

const LOS_STYLES: Record<LOSOverlayState, LOSStyle> = {
  clear: { stroke: '#16a34a' },
  partial: { stroke: '#ca8a04', dash: '6,4' },
  blocked: { stroke: '#dc2626' },
};

function coordsEqual(
  left: IHexCoordinate | null | undefined,
  right: IHexCoordinate | null | undefined,
): boolean {
  if (!left || !right) return left === right;
  return hexEquals(left, right);
}

function optionalRulesEqual(
  left: readonly string[] | undefined,
  right: readonly string[] | undefined,
): boolean {
  if (left === right) return true;
  if (left === undefined || right === undefined) return false;
  if (left.length !== right.length) return false;
  return left.every((rule, index) => rule === right[index]);
}

export function areLineOfSightOverlayPropsEqual(
  previous: LineOfSightOverlayProps,
  next: LineOfSightOverlayProps,
): boolean {
  return (
    coordsEqual(previous.origin, next.origin) &&
    coordsEqual(previous.target, next.target) &&
    previous.grid === next.grid &&
    previous.enabled === next.enabled &&
    previous.fromElevation === next.fromElevation &&
    previous.toElevation === next.toElevation &&
    optionalRulesEqual(previous.optionalRules, next.optionalRules) &&
    previous.losContext === next.losContext &&
    previous.losUnits === next.losUnits &&
    previous.observerUnitId === next.observerUnitId &&
    previous.targetUnitId === next.targetUnitId &&
    previous.combatProjection === next.combatProjection &&
    previous.testId === next.testId
  );
}

function announcementFor(classification: LOSClassification): string {
  if (classification.state === 'clear') {
    return 'Line of sight clear';
  }

  const firstAnnotation = classification.blockerAnnotations[0];
  if (classification.state === 'partial') {
    return firstAnnotation
      ? `Line of sight partial: ${firstAnnotation.title}`
      : 'Line of sight partial';
  }

  return firstAnnotation
    ? `Line of sight blocked: ${firstAnnotation.title}`
    : 'Line of sight blocked';
}

function losStateLabel(state: LOSOverlayState): string {
  switch (state) {
    case 'clear':
      return 'LOS';
    case 'partial':
      return 'P-LOS';
    case 'blocked':
      return 'NO LOS';
  }
}

function LOSStateBadge({
  classification,
  start,
  end,
  announcement,
  combatProjection,
  projection,
}: {
  readonly classification: LOSClassification;
  readonly start: { readonly x: number; readonly y: number };
  readonly end: { readonly x: number; readonly y: number };
  readonly announcement: string;
  readonly combatProjection?: ICombatRangeHex;
  readonly projection: ITabletopOverlayProjection | null;
}): React.ReactElement {
  const label = losStateLabel(classification.state);
  const width = label.length * 6 + 12;
  const combatProjectionAttributes =
    combatProjectionDataAttributes(combatProjection);

  return (
    <g
      data-testid="los-state-badge"
      data-state={classification.state}
      aria-label={announcement}
      {...combatProjectionAttributes}
    >
      <title>{announcement}</title>
      <OverlayUpright
        projection={projection}
        anchor={overlayMidpoint(start, end)}
      >
        {(mid) => {
          // The badge floats 12 units above the line midpoint on screen.
          const x = mid.x;
          const y = mid.y - 12;
          return (
            <>
              <rect
                x={x - width / 2}
                y={y - 8}
                width={width}
                height={14}
                rx={3}
                fill="#0f172a"
                fillOpacity={0.88}
                stroke={LOS_STYLES[classification.state].stroke}
                strokeWidth={1}
              />
              <text
                x={x}
                y={y + 2}
                textAnchor="middle"
                fontSize={8}
                fontWeight="bold"
                fill="#f8fafc"
              >
                {label}
              </text>
            </>
          );
        }}
      </OverlayUpright>
    </g>
  );
}

function LineOfSightOverlayComponent({
  origin,
  target,
  grid,
  enabled = true,
  fromElevation,
  toElevation,
  optionalRules,
  losContext,
  losUnits,
  observerUnitId,
  targetUnitId,
  combatProjection,
  testId = 'line-of-sight-overlay',
}: LineOfSightOverlayProps): React.ReactElement {
  const prefersReducedMotion = usePrefersReducedMotion();
  const projection = useOverlayTabletopProjection();
  const classification = useMemo(() => {
    if (!enabled || !origin || !target) return null;
    if (losContext) {
      return classifyLOS(origin, target, losContext.grid, {
        fromElevation,
        toElevation,
        losOptions: losOptionsForEndpoints(
          losContext,
          observerUnitId,
          targetUnitId,
          losUnits,
        ),
      });
    }
    if (!grid) return null;
    return classifyLOS(origin, target, grid, {
      fromElevation,
      toElevation,
      optionalRules,
    });
  }, [
    enabled,
    fromElevation,
    grid,
    losContext,
    losUnits,
    observerUnitId,
    optionalRules,
    origin,
    target,
    targetUnitId,
    toElevation,
  ]);

  if (!classification || !origin || !target) {
    return (
      <g
        pointerEvents="none"
        data-testid={testId}
        aria-label="Line of sight overlay"
        aria-live="polite"
      />
    );
  }

  const style = LOS_STYLES[classification.state];
  const start = overlayHexCenter(
    projection,
    classification.engineResult.lineOrigin ?? origin,
  );
  const end = overlayHexCenter(projection, classification.lineEnd);
  const projectionSummary = combatProjectionSummary(combatProjection);
  const announcement = projectionSummary
    ? `${announcementFor(classification)}; ${projectionSummary}`
    : announcementFor(classification);
  const combatProjectionAttributes =
    combatProjectionDataAttributes(combatProjection);
  // Fade in line + annotations together on mount/target change. Reduced
  // motion users get the overlay rendered fully opaque without animation.
  // @spec openspec/changes/add-los-and-firing-arc-overlays/tasks.md §7.4
  const fadeStyle: React.CSSProperties | undefined = prefersReducedMotion
    ? undefined
    : {
        animation: `mks-los-fade-in ${LOS_FADE_DURATION_MS}ms ease-out`,
      };

  return (
    <g
      pointerEvents="none"
      data-testid={testId}
      data-fade-duration-ms={prefersReducedMotion ? 0 : LOS_FADE_DURATION_MS}
      aria-label={announcement}
      aria-live="polite"
      style={fadeStyle}
      {...combatProjectionAttributes}
    >
      <title>{announcement}</title>
      <style>{`@keyframes mks-los-fade-in { from { opacity: 0; } to { opacity: 1; } }`}</style>
      <line
        data-testid="los-line"
        data-state={classification.state}
        x1={start.x}
        y1={start.y}
        x2={end.x}
        y2={end.y}
        stroke={style.stroke}
        strokeWidth={2}
        strokeLinecap="round"
        strokeDasharray={style.dash}
        {...combatProjectionAttributes}
      />
      <LOSStateBadge
        classification={classification}
        start={start}
        end={end}
        announcement={announcement}
        combatProjection={combatProjection}
        projection={projection}
      />
      {classification.blockerAnnotations.map((annotation) => (
        <BlockerAnnotation
          key={`${annotation.icon}-${annotation.coord.q},${annotation.coord.r}`}
          annotation={annotation}
          projection={projection}
        />
      ))}
    </g>
  );
}

export const LineOfSightOverlay = React.memo(
  LineOfSightOverlayComponent,
  areLineOfSightOverlayPropsEqual,
);

export default LineOfSightOverlay;
