/**
 * Selected-target firing preview for the compact battle map.
 *
 * Mounted by the parent inside `map-projection-layer` after the tokens. It
 * reads only the matched visible target's combat projection: the exact
 * projected need (`7+ → 8+` only when the stack proves the open number),
 * the applied cover penalty beside its true blocker, target woods or smoke
 * as terrain rather than cover, and a small mark at a known blocker when
 * line of sight is blocked and no attack exists. Badges stay upright at
 * their lifted hexes, avoid units and labels, and never take pointer events.
 */

import React from 'react';

import type { ICombatRangeHex, IHexCoordinate } from '@/types/gameplay';

import { ICON_SIZES } from '@/components/ui/SvgIcon';
import { coordToKey } from '@/utils/gameplay/hexMath';

import type { ShotSymbol } from '../AttackIntentComposer/shotSymbolCatalog';

import { ShotIcon, terrainSymbol } from '../AttackIntentComposer/ShotSymbols';
import { useMapSideLook } from '../compactBattle/BattleSurface';
import { requiredRoll } from '../rollReadout';
import {
  CHIP_GAP,
  CHIP_HEIGHT,
  useShotPlacement,
} from './CoverShotPreview.layout';
import {
  buildCoverShotPreviewModel,
  type ICoverShotCoverBadge,
  type ICoverShotModel,
} from './CoverShotPreview.model';
import {
  ScreenSizedOverlay,
  overlayHexCenter,
  type IOverlayPoint,
  type ITabletopOverlayProjection,
} from './Overlays.tabletopAnchor';

const PANEL = 'var(--tactical-surface)';
const PANEL_OPACITY = 0.91;
const NEED_INK = '#ffebbe';
const COVER_INK = '#ffda80';
const TERRAIN_INK = '#b8eda4';
const BLOCKED_INK = '#ffb499';
const BLOCKED_FILL = '#47292b';

const CHIP_FONT = 12;
const CHIP_CHAR_WIDTH = 7;
// The symbol already carries its own side bearings. Keep the full inline
// icon and a 12px penalty legible in the gaps between nearby miniatures.
const SYMBOL_SPACE = ICON_SIZES.inline + 1;
const BLOCKED_RADIUS = 9;

export interface CoverShotPreviewProps {
  /** Roll and cover require a focused target. Split orders persist while browsing. */
  readonly combat?: ICombatRangeHex;
  readonly occupied?: readonly IHexCoordinate[];
  readonly splitTargets?: readonly {
    readonly id: string;
    readonly position: IHexCoordinate;
    readonly number: number;
  }[];
}

interface IChip {
  readonly testId: string;
  readonly text: string;
  readonly ink: string;
  readonly symbol?: ShotSymbol;
  readonly attributes?: Readonly<Record<string, string>>;
}

function chipWidth(text: string, symbol?: ShotSymbol): number {
  return (
    Array.from(text).length * CHIP_CHAR_WIDTH + (symbol ? SYMBOL_SPACE + 4 : 10)
  );
}

function rowWidth(chips: readonly IChip[]): number {
  return (
    chips.reduce((sum, chip) => sum + chipWidth(chip.text, chip.symbol), 0) +
    CHIP_GAP * Math.max(0, chips.length - 1)
  );
}

function ChipRow({
  chips,
  origin,
  offset,
  leader,
}: {
  readonly offset: IOverlayPoint;
  readonly leader: boolean;
  readonly chips: readonly IChip[];
  readonly origin: IOverlayPoint;
}): React.ReactElement {
  const cx = origin.x + offset.x;
  const cy = origin.y + offset.y;
  const start = leader
    ? Math.min(0.45, 11 / Math.hypot(offset.x, offset.y))
    : 0;
  let left = cx - rowWidth(chips) / 2;
  return (
    <>
      {leader && (
        <line
          x1={origin.x + start * offset.x}
          y1={origin.y + start * offset.y}
          x2={cx}
          y2={cy}
          stroke={chips[0].ink}
          strokeWidth={1.5}
          strokeLinecap="round"
        />
      )}
      {chips.map((chip) => {
        const width = chipWidth(chip.text, chip.symbol);
        const x = left;
        left += width + CHIP_GAP;
        return (
          <g
            key={chip.testId}
            data-testid={chip.testId}
            data-shot-symbol={chip.symbol}
            {...chip.attributes}
          >
            <rect
              x={x}
              y={cy - CHIP_HEIGHT / 2}
              width={width}
              height={CHIP_HEIGHT}
              rx={CHIP_HEIGHT / 2}
              fill={PANEL}
              fillOpacity={PANEL_OPACITY}
              stroke={chip.ink}
              strokeWidth={1}
            />
            {chip.symbol && (
              <g
                transform={`translate(${x + 1} ${cy - ICON_SIZES.inline / 2})`}
                color={chip.ink}
              >
                <ShotIcon symbol={chip.symbol} />
              </g>
            )}
            <text
              x={x + (width + (chip.symbol ? SYMBOL_SPACE : 0)) / 2}
              y={cy}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={CHIP_FONT}
              fontWeight={700}
              fill={chip.ink}
            >
              {chip.text}
            </text>
          </g>
        );
      })}
    </>
  );
}

function AnchoredRow({
  projection,
  hex,
  chips,
  offset,
  cover = false,
}: {
  readonly offset?: IOverlayPoint;
  readonly cover?: boolean;
  readonly projection: ITabletopOverlayProjection | null;
  readonly hex: IHexCoordinate;
  readonly chips: readonly IChip[];
}): React.ReactElement | null {
  if (!offset || chips.length === 0) return null;
  const leader = cover ? !!(offset.x || offset.y) : offset.x !== 0;
  return (
    <ScreenSizedOverlay
      projection={projection}
      anchor={overlayHexCenter(projection, hex)}
    >
      {(origin) => (
        <ChipRow
          chips={chips}
          origin={origin}
          offset={offset}
          leader={leader}
        />
      )}
    </ScreenSizedOverlay>
  );
}

function targetChips(model: ICoverShotModel): IChip[] {
  const chips: IChip[] = [];
  if (model.targetNumber !== undefined) {
    chips.push({
      testId: 'cover-shot-preview-need',
      text: requiredRoll(model.targetNumber, model.openTargetNumber),
      ink: NEED_INK,
      attributes: {
        'data-target-number': String(model.targetNumber),
        ...(model.openTargetNumber === undefined
          ? {}
          : { 'data-open-target-number': String(model.openTargetNumber) }),
      },
    });
  }
  if (model.cover?.at === 'target') chips.push(coverChip(model.cover));
  if (model.terrain) {
    chips.push({
      testId: 'cover-shot-preview-terrain',
      text: `+${model.terrain.penalty}`,
      symbol: terrainSymbol(model.terrain.kind),
      ink: TERRAIN_INK,
      attributes: {
        'data-terrain-penalty': String(model.terrain.penalty),
        'data-hex': coordToKey(model.terrain.anchor),
      },
    });
  }
  return chips;
}

function targetRows(
  model: ICoverShotModel,
  place: ReturnType<typeof useShotPlacement>['place'],
) {
  const roll = targetChips(model);
  if (!roll.length) return [];
  const placeRoll = (chips: readonly IChip[]) => ({
    chips,
    offset: place(
      model.target,
      rowWidth(chips),
      'roll',
      rowWidth(chips.slice(0, 1)),
    ),
  });
  const row = placeRoll(roll);
  // Between the key and another unit the roll may fit alone. Give it
  // priority, then try the other badges in the remaining gaps.
  if (row.offset || roll.length === 1) return [row];
  return roll.map((chip) => placeRoll([chip]));
}

function coverChip(cover: ICoverShotCoverBadge): IChip {
  return {
    testId: 'cover-shot-preview-cover',
    text: `+${cover.penalty}`,
    symbol: cover.kind === 'hull-down' ? 'hull_down' : 'cover',
    ink: COVER_INK,
    attributes: {
      'data-cover-kind': cover.kind,
      'data-cover-penalty': String(cover.penalty),
      'data-anchor': cover.at,
      'data-hex': coordToKey(cover.anchor),
    },
  };
}

function BlockedMark({
  projection,
  hex,
  reason,
}: {
  readonly projection: ITabletopOverlayProjection | null;
  readonly hex: IHexCoordinate;
  readonly reason: string;
}): React.ReactElement {
  const slash = BLOCKED_RADIUS * 0.55;
  return (
    <g
      data-testid="cover-shot-preview-los-blocked"
      data-hex={coordToKey(hex)}
      data-reason={reason}
    >
      <ScreenSizedOverlay
        projection={projection}
        anchor={overlayHexCenter(projection, hex)}
      >
        {({ x, y }) => (
          <>
            <circle
              cx={x}
              cy={y}
              r={BLOCKED_RADIUS}
              fill={BLOCKED_FILL}
              stroke={BLOCKED_INK}
              strokeWidth={1.4}
            />
            <path
              d={`M${x - slash} ${y + slash}L${x + slash} ${y - slash}`}
              stroke={BLOCKED_INK}
              strokeWidth={2}
              strokeLinecap="round"
            />
          </>
        )}
      </ScreenSizedOverlay>
    </g>
  );
}

export function CoverShotPreview({
  combat,
  occupied,
  splitTargets,
}: CoverShotPreviewProps): React.ReactElement | null {
  const { projection, place, placeNumber } = useShotPlacement(occupied);
  const look = useMapSideLook();
  const model = buildCoverShotPreviewModel(combat);
  if (!model && !splitTargets?.length) return null;
  const blocker =
    model?.kind === 'shot' && model.cover?.at === 'blocker'
      ? model.cover
      : undefined;
  const cover = blocker ? [coverChip(blocker)] : [];
  // Give the wider roll first choice of a gap before placing the blocker.
  const rows = model?.kind === 'shot' ? targetRows(model, place) : [];

  const preview = model && (
    <g
      data-testid="cover-shot-preview"
      data-preview-kind={model.kind}
      pointerEvents="none"
      aria-hidden="true"
    >
      {model.kind === 'blocked' ? (
        <BlockedMark
          projection={projection}
          hex={model.anchor}
          reason={model.reason}
        />
      ) : (
        <>
          {blocker && (
            <AnchoredRow
              projection={projection}
              hex={blocker.anchor}
              cover
              offset={place(blocker.anchor, rowWidth(cover), 'cover')}
              chips={cover}
            />
          )}
          {rows.map(({ chips, offset }) => (
            <AnchoredRow
              key={chips[0].testId}
              projection={projection}
              hex={model.target}
              offset={offset}
              chips={chips}
            />
          ))}
        </>
      )}
    </g>
  );
  if (!splitTargets?.length) return preview;
  return (
    <>
      {preview}
      <g pointerEvents="none" aria-hidden="true">
        {splitTargets.map(({ id, position, number }) => {
          const offset = placeNumber(
            position,
            id,
            String(number).length * CHIP_CHAR_WIDTH + 4,
          );
          if (!offset) return null;
          return (
            <ScreenSizedOverlay
              key={id}
              projection={projection}
              anchor={overlayHexCenter(projection, position)}
            >
              {({ x, y }) => (
                <text
                  data-split-target={id}
                  x={x + offset.x}
                  y={y + offset.y}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={CHIP_FONT}
                  fontWeight={700}
                  fill={look(id)?.ink ?? 'currentColor'}
                  stroke={PANEL}
                  strokeWidth={3}
                  strokeLinejoin="round"
                  paintOrder="stroke"
                >
                  {number}
                </text>
              )}
            </ScreenSizedOverlay>
          );
        })}
      </g>
    </>
  );
}
