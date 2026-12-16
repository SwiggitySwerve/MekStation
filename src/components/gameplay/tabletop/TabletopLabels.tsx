/**
 * Overhead identity tags for the tabletop view: one screen-upright,
 * counter-scaled plate per visible unit with a bright shaft-and-point
 * direction arrow in its own dark well, a short chassis name ("Wasp 2"), and
 * the side shown by both colour and shape (allied disc, opposing diamond).
 * Plates sit above each unit's measured silhouette, never on its head.
 *
 * Mounted last inside the transformed projection group. Tags are purely
 * visual: every element has pointer-events none and the map keeps its own
 * hit targets. Fog: tokens fail closed through `isTokenVisibleToViewer`
 * before any name, facing or flag is read, so hidden and last-known contacts
 * produce nothing here.
 *
 * The chosen attack target (`targetUnitId`, the map's existing target) gets
 * amber corner brackets hugging its tag and a "Target" tab above it. Valid
 * but unchosen targets keep their plain tag, so the choice reads distinctly
 * from the red valid-target rings. Only a tag that passed the fog guard can
 * carry it; wrecks never do. The marker draws outside the plate without
 * changing its size; the layout reserves its footprint so the tab is not cut
 * by the top edge or drawn over another tag.
 *
 * Compact view: `movementLookup` (the projection frame the cells draw from)
 * gives the reachable cost chips near labelled units, and names keep off
 * them when a slot allows.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import React, { useMemo, useState } from 'react';

import type { ITabletopProjection } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import type { IUnitToken } from '@/types/gameplay';

import { isTokenVisibleToViewer } from '@/components/gameplay/fogVisibility';
import {
  useTabletopOccupied,
  useTabletopSpacing,
} from '@/components/gameplay/HexMapDisplay/TabletopContext';
import { tabletopHeadingDegrees } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { GameSide, TokenUnitType } from '@/types/gameplay';
import { getFacingName } from '@/utils/gameplay/unitPosition';

import {
  movementChipKeepouts,
  type ILabelMovementSource,
} from './labelKeepouts';
import {
  LABEL_NAME_MIN_SCALE,
  LABEL_TARGET_MARKER,
  LabelDetail,
  layoutTabletopLabels,
  type ILabelLayoutItem,
  type ILabelPlacement,
  type ILabelPlateMetrics,
  type ILabelRect,
} from './labelLayout';
import { deriveLabelNames, type ILabelName } from './labelNames';
import { useLabelTextMeasure } from './labelTextMeasure';
import {
  TabletopHeadingTag,
  tabletopSideColor,
} from './TabletopLabels.headingTag';
import { tabletopLabelModelBounds } from './TabletopLabels.modelBounds';
import { miniatureTransform } from './tabletopSpacing';

export interface ITabletopLabelsProps {
  readonly tokens: readonly IUnitToken[];
  readonly projection: ITabletopProjection;
  /** CSS px per world unit at the current zoom. */
  readonly scale: number;
  /**
   * Visible viewport in svg world units (camera owner's rect). Tags stay
   * inside it; units wholly outside it get none. Null: unbounded.
   */
  readonly visibleRect?: ILabelRect | null;
  /** The chosen attack target; its tag carries the target marker. */
  readonly targetUnitId?: string | null;
  /**
   * Compact view only: per-cell movement the cells draw as cost chips.
   * Names keep off reachable chips near labelled units. Null: no keep-outs.
   */
  readonly movementLookup?: ReadonlyMap<string, ILabelMovementSource> | null;
}

const PLATE_FILL = 'rgba(7, 12, 16, 0.9)';
const TEXT_FILL = 'var(--tactical-text-strong, #f1f6f8)';
const TARGET_FILL = '#ffd23f';
const TARGET_INK = '#05090c';
/** Marker geometry has one owner: the layout reserves the same footprint. */
const TARGET_GAP = LABEL_TARGET_MARKER.gap;
const TARGET_ARM = LABEL_TARGET_MARKER.arm;
const TARGET_CAPTION_PX = LABEL_TARGET_MARKER.captionPx;
const TARGET_CAPTION_HEIGHT = LABEL_TARGET_MARKER.captionHeight;
const TARGET_CAPTION_WIDTH = LABEL_TARGET_MARKER.captionWidth;

/** Lower places first: selected, active, primary then secondary target. */
export function tabletopLabelPriority(token: IUnitToken): number {
  if (token.isSelected) return 0;
  if (token.isDestroyed) return 5;
  if (token.isActiveUnit) return 1;
  if (token.isActiveTarget) return 2;
  if (token.isSecondaryTarget) return 3;
  return 4;
}

/** True when this token's tag carries the chosen-target marker. */
function isChosenTarget(
  token: IUnitToken,
  targetUnitId: string | null,
): boolean {
  return (
    targetUnitId !== null && token.unitId === targetUnitId && !token.isDestroyed
  );
}

/** Tokens that get a tag: visible to the viewer and standing on the map. */
export function labelledTokens(
  tokens: readonly IUnitToken[],
): readonly IUnitToken[] {
  // Fog guard first: nothing else on a token is read until it passes.
  return tokens
    .filter((token) => isTokenVisibleToViewer(token))
    .filter(
      (token) =>
        !(token.unitType === TokenUnitType.BattleArmor && token.mountedOn),
    );
}

export function tabletopLabelAccessibleName(
  token: IUnitToken,
  name: ILabelName,
  chosenTarget = false,
): string {
  const side = token.side === GameSide.Player ? 'allied' : 'opposing';
  const ordinal = name.ordinal === null ? '' : ` ${name.ordinal}`;
  const state = token.isDestroyed
    ? 'destroyed'
    : `facing ${getFacingName(token.facing)?.toLowerCase() ?? 'unknown'}`;
  const target = chosenTarget ? ', chosen target' : '';
  return `${name.accessible}${ordinal}, ${side}, ${state}${target}`;
}

function SideGlyph({
  side,
  plate,
}: {
  readonly side: GameSide;
  readonly plate: ILabelPlateMetrics;
}): React.ReactElement {
  const fill = tabletopSideColor(side);
  const cx = plate.glyphCx;
  const cy = plate.height / 2;
  const half = plate.glyphHalf;
  return side === GameSide.Player ? (
    <circle
      data-testid="tabletop-label-side-allied"
      cx={cx}
      cy={cy}
      r={half * 0.85}
      fill={fill}
    />
  ) : (
    <polygon
      data-testid="tabletop-label-side-opposing"
      points={`${cx},${cy - half} ${cx + half},${cy} ${cx},${cy + half} ${cx - half},${cy}`}
      fill={fill}
    />
  );
}

/** Four corner brackets around the tag rect plus a "Target" tab centred above it. */
function TargetMarker({
  width,
  height,
}: {
  readonly width: number;
  readonly height: number;
}): React.ReactElement {
  const left = -TARGET_GAP;
  const top = -TARGET_GAP;
  const right = width + TARGET_GAP;
  const bottom = height + TARGET_GAP;
  const arm = Math.min(TARGET_ARM, (bottom - top) / 2);
  const d = [
    `M${left},${top + arm}V${top}H${left + arm}`,
    `M${right - arm},${top}H${right}V${top + arm}`,
    `M${right},${bottom - arm}V${bottom}H${right - arm}`,
    `M${left + arm},${bottom}H${left}V${bottom - arm}`,
  ].join('');
  const tabX = width / 2 - TARGET_CAPTION_WIDTH / 2;
  const tabY = top - TARGET_CAPTION_HEIGHT - LABEL_TARGET_MARKER.captionGap;
  return (
    <g data-testid="tabletop-label-target-marker" pointerEvents="none">
      <path
        d={d}
        fill="none"
        stroke={TARGET_INK}
        strokeWidth={4.5}
        strokeLinecap="square"
      />
      <path
        d={d}
        fill="none"
        stroke={TARGET_FILL}
        strokeWidth={2.5}
        strokeLinecap="square"
      />
      <rect
        x={tabX}
        y={tabY}
        width={TARGET_CAPTION_WIDTH}
        height={TARGET_CAPTION_HEIGHT}
        rx={3}
        fill={TARGET_FILL}
        stroke={TARGET_INK}
        strokeWidth={1}
      />
      <text
        data-testid="tabletop-label-target-caption"
        x={width / 2}
        y={tabY + TARGET_CAPTION_HEIGHT / 2}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={TARGET_CAPTION_PX}
        fontWeight={800}
        letterSpacing={0.6}
        fill={TARGET_INK}
        aria-hidden="true"
      >
        Target
      </text>
    </g>
  );
}

interface ITagProps {
  readonly token: IUnitToken;
  readonly name: ILabelName;
  readonly placement: ILabelPlacement;
  readonly anchor: { readonly x: number; readonly y: number };
  readonly headingDegrees: number;
  readonly chosenTarget: boolean;
}

function TabletopTag({
  token,
  name,
  placement,
  anchor,
  headingDegrees,
  chosenTarget,
}: ITagProps): React.ReactElement {
  const { rect, detail, leader, wellSize, plate } = placement;
  const x = rect.x - anchor.x;
  const y = rect.y - anchor.y;
  const text =
    detail === LabelDetail.Full
      ? name.full
      : detail === LabelDetail.Short
        ? name.short
        : null;
  const label = tabletopLabelAccessibleName(token, name, chosenTarget);
  const wellCentre =
    plate === null ? wellSize / 2 : plate.wellInset + plate.wellPx / 2;
  return (
    <g
      data-testid="tabletop-label"
      data-unit-id={token.unitId}
      data-detail={detail}
      data-slot={placement.slot}
      data-well-size={wellSize}
      data-chosen-target={chosenTarget ? 'true' : undefined}
      role="img"
      aria-label={label}
      pointerEvents="none"
    >
      <title>{label}</title>
      {leader && (
        <line
          data-testid="tabletop-label-leader"
          x1={leader.from.x - anchor.x}
          y1={leader.from.y - anchor.y}
          x2={leader.to.x - anchor.x}
          y2={leader.to.y - anchor.y}
          stroke={PLATE_FILL}
          strokeWidth={1.7}
          strokeLinecap="round"
        />
      )}
      <g transform={`translate(${x} ${y})`}>
        {text !== null && plate !== null && (
          <>
            <rect
              width={rect.width}
              height={rect.height}
              rx={plate.radius}
              fill={PLATE_FILL}
              stroke={tabletopSideColor(token.side)}
              strokeWidth={1.25}
              opacity={token.isDestroyed ? 0.75 : 1}
            />
            <SideGlyph side={token.side} plate={plate} />
            <text
              x={plate.textLeft}
              y={plate.height / 2}
              dominantBaseline="central"
              fontSize={plate.fontPx}
              fontWeight={700}
              fill={TEXT_FILL}
              opacity={token.isDestroyed ? 0.7 : 1}
              aria-hidden="true"
            >
              {text}
            </text>
          </>
        )}
        <g transform={`translate(${wellCentre} ${wellCentre})`}>
          <TabletopHeadingTag
            size={wellSize}
            headingDegrees={headingDegrees}
            side={token.side}
            destroyed={token.isDestroyed}
          />
        </g>
        {chosenTarget && (
          <TargetMarker width={rect.width} height={rect.height} />
        )}
      </g>
    </g>
  );
}

export function TabletopLabels({
  tokens,
  projection,
  scale,
  visibleRect = null,
  targetUnitId = null,
  movementLookup = null,
}: ITabletopLabelsProps): React.ReactElement | null {
  const spacing = useTabletopSpacing();
  const occupied = useTabletopOccupied();
  const [group, setGroup] = useState<SVGGElement | null>(null);
  const measureText = useLabelTextMeasure(group);
  const visible = useMemo(() => labelledTokens(tokens), [tokens]);
  // Chips near labelled units only (19 cells each), never the whole board;
  // nothing here reads hover, so a hover cannot move a tag.
  const keepouts = useMemo(
    () =>
      movementLookup
        ? movementChipKeepouts(
            visible.map((t) => t.position),
            movementLookup,
            projection.screen,
            scale,
            { rotationStep: projection.rotationStep, occupied },
          )
        : null,
    [visible, movementLookup, projection, scale, occupied],
  );
  const model = useMemo(() => {
    const names = deriveLabelNames(visible);
    const byId = new Map(visible.map((token) => [token.unitId, token]));
    const anchors = new Map<string, { x: number; y: number }>();
    const items: ILabelLayoutItem[] = visible.map((token) => {
      const screen = projection.screen(token.position);
      const anchor = {
        x: (screen.x + (spacing.get(token.unitId) ?? 0)) * scale,
        y: screen.y * scale,
      };
      anchors.set(token.unitId, anchor);
      const priority = tabletopLabelPriority(token);
      const name = names.get(token.unitId);
      return {
        id: token.unitId,
        anchor,
        priority,
        fullText: name?.full ?? '',
        shortText: name?.short ?? '',
        namesAllowed: scale >= LABEL_NAME_MIN_SCALE || priority <= 3,
        model: tabletopLabelModelBounds(token, projection.rotationStep),
        marked: isChosenTarget(token, targetUnitId),
      };
    });
    // Anchors are projected world points times scale; so is the viewport.
    const viewport = visibleRect && {
      x: visibleRect.x * scale,
      y: visibleRect.y * scale,
      width: visibleRect.width * scale,
      height: visibleRect.height * scale,
    };
    const placements = layoutTabletopLabels(items, {
      scale,
      viewport,
      measureText,
      keepouts,
    });
    return { byId, names, anchors, placements };
  }, [
    visible,
    projection,
    scale,
    visibleRect,
    spacing,
    measureText,
    keepouts,
    targetUnitId,
  ]);

  if (model.placements.length === 0 || !(scale > 0)) return null;
  const inverse = 1 / scale;

  return (
    <g
      ref={setGroup}
      data-testid="tabletop-labels"
      pointerEvents="none"
      style={{ pointerEvents: 'none' }}
      fontFamily="inherit"
    >
      {model.placements.map((placement) => {
        const token = model.byId.get(placement.id);
        const name = model.names.get(placement.id);
        const anchor = model.anchors.get(placement.id);
        if (!token || !name || !anchor) return null;
        const centre = projection.center(token.position);
        return (
          <g
            key={placement.id}
            transform={`translate(${centre.x} ${centre.y})`}
          >
            <g
              transform={miniatureTransform(
                projection,
                spacing.get(token.unitId) ?? 0,
              )}
            >
              <g transform={`scale(${inverse})`}>
                <TabletopTag
                  chosenTarget={isChosenTarget(token, targetUnitId)}
                  token={token}
                  name={name}
                  placement={placement}
                  anchor={anchor}
                  headingDegrees={tabletopHeadingDegrees(
                    token.facing,
                    projection.rotationStep,
                  )}
                />
              </g>
            </g>
          </g>
        );
      })}
    </g>
  );
}

export { TabletopHeadingTag } from './TabletopLabels.headingTag';
export type { ITabletopHeadingTagProps } from './TabletopLabels.headingTag';
