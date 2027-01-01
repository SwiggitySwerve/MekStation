import React from 'react';

import type { IUnitToken } from '@/types/gameplay';
import type { IBoardSize } from '@/utils/gameplay/boardShape';

import { GameSide } from '@/types/gameplay';
import { getFacingName } from '@/utils/gameplay/unitPosition';

import type { ILabelName } from './labelNames';

import { useBattleSides } from '../battleSidesContext';
import { useBattleSurface } from '../compactBattle/BattleSurface';
import { NewlyFound } from '../FoundNotice';
import { useNamedBoard } from '../HexMapDisplay/BoardDirections';
import { shownFacing } from '../HexMapDisplay/projection';
import { sideLook, spokenSide } from '../sideLook';
import { PRONE_FILL } from '../UnitToken/TokenStatusMarkers';
import { LabelDetail, type ILabelPlacement } from './labelLayout';
import {
  TabletopHeadingTag,
  tabletopSideColor,
} from './TabletopLabels.headingTag';
import {
  LabelLeader,
  PLATE_FILL,
  SideGlyph,
  TargetMarker,
  TARGET_FILL,
} from './TabletopLabels.markers';
import { SELECTION_COLOR } from './TabletopMech.base';
import {
  FeedbackText,
  feedbackText,
  statusSigns,
  StatusIcons,
  TagFeedback,
} from './TagFeedback';

const TEXT_FILL = 'var(--tactical-text-strong, #f1f6f8)';

/** What a prone unit's tag adds to the name. */
export const PRONE_WORD = ' Prone';
export const liesProne = (token: IUnitToken): boolean =>
  token.isProne === true && !token.isDestroyed;

export function tabletopLabelAccessibleName(
  token: IUnitToken,
  name: ILabelName,
  chosenTarget = false,
  viewerSide: GameSide | null = GameSide.Player,
  sides: readonly GameSide[] = [],
  board?: IBoardSize,
): string {
  const side = spokenSide(token.side, viewerSide, sides);
  const ordinal = name.ordinal === null ? '' : ` ${name.ordinal}`;
  const state = token.isDestroyed
    ? 'destroyed'
    : `facing ${getFacingName(shownFacing(token.facing, board))?.toLowerCase() ?? 'unknown'}`;
  const target = chosenTarget ? ', chosen target' : '';
  const player = token.playedBy ? ', played by the computer' : '';
  return `${name.accessible}${ordinal}, ${side}${player}, ${state}${target}`;
}

interface ITagProps {
  /** Orbit projects the heading each frame and leaves all picks on its canvas. */
  readonly orbit?: boolean;
  readonly viewerSide: GameSide | null;
  readonly token: IUnitToken;
  readonly name: ILabelName;
  readonly placement: ILabelPlacement;
  readonly anchor: { readonly x: number; readonly y: number };
  readonly headingDegrees: number;
  readonly chosenTarget: boolean;
  readonly moving: boolean;
}

export function TabletopTag({
  orbit = false,
  viewerSide,
  token,
  name,
  placement,
  anchor,
  headingDegrees,
  chosenTarget,
  moving,
}: ITagProps): React.ReactElement {
  const { rect, detail, leader, wellSize, plate } = placement;
  const x = rect.x - anchor.x;
  const y = rect.y - anchor.y;
  const text = detail === LabelDetail.Arrow ? null : name[detail];
  const reading = React.useContext(TagFeedback).get(token.unitId);
  const label =
    tabletopLabelAccessibleName(
      token,
      name,
      chosenTarget,
      viewerSide,
      useBattleSides(),
      useNamedBoard(),
    ) +
    feedbackText(reading) +
    statusSigns(reading)
      .map((sign) => ', ' + sign.label)
      .join('');
  const look = sideLook(token.side, viewerSide);
  const { paint } = look;
  const surface = useBattleSurface();
  const focused = surface?.focusedId === token.unitId;
  const found = React.useContext(NewlyFound).has(token.unitId);
  const interactive =
    !orbit &&
    (plate !== null || placement.focusChip) &&
    surface?.canFocus(token.unitId);
  // Clip only the transparent focus target. The plate stays whole while
  // every reachable hex keeps its own central tap area.
  const cutouts = placement.focusCutouts;
  const clipPath = cutouts?.length
    ? `path(evenodd, "M0 0H${rect.width}V${rect.height}H0Z ${cutouts
        .map(
          ({ x, y, width, height }) =>
            `M${x} ${y}h${width}v${height}h-${width}Z`,
        )
        .join(' ')}")`
    : undefined;
  const action = focused ? 'Show battlefield' : 'Focus on';
  const wellCentre =
    plate === null ? rect.width / 2 : plate.wellInset + plate.wellPx / 2;
  return (
    <g
      data-testid="tabletop-label"
      data-unit-id={token.unitId}
      data-detail={detail}
      data-slot={placement.slot}
      data-well-size={wellSize}
      data-chosen-target={chosenTarget ? 'true' : undefined}
      data-newly-found={found || undefined}
      role={interactive ? 'group' : 'img'}
      aria-label={interactive ? undefined : label}
      pointerEvents="none"
    >
      <title>{interactive ? action + ' ' + label : label}</title>
      {leader && <LabelLeader leader={leader} anchor={anchor} side={paint} />}
      <g transform={`translate(${x} ${y})`}>
        {text !== null && plate !== null && (
          <>
            <rect
              width={rect.width}
              height={rect.height}
              rx={plate.radius}
              fill={PLATE_FILL}
              stroke={moving ? SELECTION_COLOR : tabletopSideColor(paint)}
              strokeWidth={found ? 3 : moving ? 2 : 1.25}
              opacity={token.isDestroyed ? 0.75 : 1}
            />
            <SideGlyph side={token.side} look={look} plate={plate} />
            <text
              x={plate.textLeft}
              y={plate.height / 2}
              dominantBaseline="central"
              fontSize={plate.fontPx}
              fontWeight={700}
              fill={found ? tabletopSideColor(paint) : TEXT_FILL}
              opacity={token.isDestroyed && !reading ? 0.7 : 1}
              aria-hidden="true"
            >
              {text}
              {liesProne(token) && (
                <tspan fill={PRONE_FILL}>{PRONE_WORD}</tspan>
              )}
              <FeedbackText value={reading} />
            </text>
            {reading && (
              <StatusIcons
                value={reading}
                right={rect.width - plate.rightPad}
                height={plate.height}
              />
            )}
          </>
        )}
        <g transform={`translate(${wellCentre} ${wellCentre})`}>
          <g
            style={
              orbit ? { transform: 'rotate(var(--orbit-facing))' } : undefined
            }
          >
            <TabletopHeadingTag
              size={wellSize}
              headingDegrees={headingDegrees}
              side={paint}
              destroyed={token.isDestroyed}
            />
          </g>
        </g>
        {interactive && (
          <rect
            role="button"
            tabIndex={0}
            aria-pressed={focused}
            aria-label={action + ' ' + label}
            data-testid={'unit-focus-label-' + token.unitId}
            width={rect.width}
            height={rect.height}
            rx={plate?.radius}
            fill="transparent"
            stroke={focused ? TARGET_FILL : 'none'}
            strokeWidth={1.6}
            pointerEvents="all"
            style={{ cursor: 'pointer', clipPath }}
            onPointerDown={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              surface?.focusUnit(token.unitId);
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return;
              event.preventDefault();
              event.stopPropagation();
              if (!event.repeat) surface?.focusUnit(token.unitId);
            }}
          />
        )}
        {chosenTarget && (
          <TargetMarker width={rect.width} height={rect.height} />
        )}
      </g>
    </g>
  );
}
