/**
 * Overhead identity tags for the tabletop view: one screen-upright,
 * counter-scaled plate per visible unit with a bright shaft-and-point
 * direction arrow in its own dark well, a short chassis name ("Wasp 2"), and
 * the side shown by both colour and shape (allied disc, opposing diamond).
 * Plates sit above each unit's measured silhouette, never on its head.
 *
 * Mounted last inside the transformed projection group. Only the named
 * allied plate in compact combat is tappable. Leader lines, facing discs and
 * all ordinary map tags leave the board's hit targets untouched. Fog: tokens fail closed through `isTokenVisibleToViewer`
 * before any name, facing or flag is read, so hidden and last-known contacts
 * produce nothing here.
 *
 * A prone unit's tag says so after the name. Where no name fits, a small
 * "Prone" stands over the unit itself, unless it would lie on another one.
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
 */
import React, { useMemo, useState } from 'react';

import type { ITabletopProjection } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import type { IUnitToken } from '@/types/gameplay';

import { isTokenVisibleToViewer } from '@/components/gameplay/fogVisibility';
import {
  TabletopFootprintsContext,
  useTabletopOccupied,
  useTabletopSpacing,
} from '@/components/gameplay/HexMapDisplay/TabletopContext';
import { tabletopHeadingDegrees } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { GameSide, TokenUnitType } from '@/types/gameplay';
import { getFacingName } from '@/utils/gameplay/unitPosition';

import { useBattleMiniatures } from '../battleMiniatures/BattleMiniatureContext';
import { useBattleSides } from '../battleSidesContext';
import { useBattleSurface } from '../compactBattle/BattleSurface';
import { NewlyFound } from '../FoundNotice';
import { hostedMoverId } from '../HexMapDisplay/unitFocus';
import { spokenSide } from '../sideLook';
import {
  PRONE_FILL,
  ProneTag,
  proneTagRect,
} from '../UnitToken/TokenStatusMarkers';
import {
  movementChipKeepouts,
  type ILabelMovementSource,
} from './labelKeepouts';
import {
  LABEL_NAME_MIN_SCALE,
  LabelDetail,
  layoutTabletopScene,
  rectsOverlap,
  tabletopLabelPriority,
  isChosenTarget,
  type ILabelLayoutItem,
  type ILabelPlacement,
  type ILabelRect,
} from './labelLayout';
import { deriveLabelNames, type ILabelName } from './labelNames';
import { useLabelTextMeasure } from './labelTextMeasure';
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
import { tabletopLabelModelBounds } from './TabletopLabels.modelBounds';
import { SELECTION_COLOR } from './TabletopMech.base';
import { miniatureTransform } from './tabletopSpacing';

export interface ITabletopLabelsProps {
  readonly children?: React.ReactNode;
  /** Null for a neutral spectator. Side colours stay fixed across seats. */
  readonly viewerSide?: GameSide | null;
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
  /** HUD and route annotations in the same projected CSS pixels as the plates. */
  readonly overlayKeepouts?: readonly ILabelRect[];
  /**
   * Publish the drawn plates, models and keep-outs to `children` through
   * TabletopFootprintsContext outside shooting too. Shooting always does.
   */
  readonly publishFootprints?: boolean;
}

const TEXT_FILL = 'var(--tactical-text-strong, #f1f6f8)';

export { tabletopLabelPriority } from './labelLayout';

/** What a prone unit's tag adds to the name. */
const PRONE_WORD = ' Prone';
const liesProne = (token: IUnitToken): boolean =>
  token.isProne === true && !token.isDestroyed;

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
  viewerSide: GameSide | null = GameSide.Player,
  sides: readonly GameSide[] = [],
): string {
  const side = spokenSide(token.side, viewerSide, sides);
  const ordinal = name.ordinal === null ? '' : ` ${name.ordinal}`;
  const state = token.isDestroyed
    ? 'destroyed'
    : `facing ${getFacingName(token.facing)?.toLowerCase() ?? 'unknown'}`;
  const target = chosenTarget ? ', chosen target' : '';
  const player = token.playedBy ? ', played by the computer' : '';
  return `${name.accessible}${ordinal}, ${side}${player}, ${state}${target}`;
}

interface ITagProps {
  readonly viewerSide: GameSide | null;
  readonly token: IUnitToken;
  readonly name: ILabelName;
  readonly placement: ILabelPlacement;
  readonly anchor: { readonly x: number; readonly y: number };
  readonly headingDegrees: number;
  readonly chosenTarget: boolean;
}

function TabletopTag({
  viewerSide,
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
  const text = detail === LabelDetail.Arrow ? null : name[detail];
  const label = tabletopLabelAccessibleName(
    token,
    name,
    chosenTarget,
    viewerSide,
    useBattleSides(),
  );
  const surface = useBattleSurface();
  const focused = surface?.focusedId === token.unitId;
  const moving = token.isSelected && hostedMoverId(surface) === token.unitId;
  const found = React.useContext(NewlyFound).has(token.unitId);
  const interactive =
    text !== null && plate !== null && surface?.canFocus(token.unitId);
  const action = focused ? 'Show battlefield' : 'Focus on';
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
      data-newly-found={found || undefined}
      role={interactive ? 'group' : 'img'}
      aria-label={interactive ? undefined : label}
      pointerEvents="none"
    >
      <title>{interactive ? action + ' ' + label : label}</title>
      {leader && (
        <LabelLeader leader={leader} anchor={anchor} side={token.side} />
      )}
      <g transform={`translate(${x} ${y})`}>
        {text !== null && plate !== null && (
          <>
            <rect
              width={rect.width}
              height={rect.height}
              rx={plate.radius}
              fill={PLATE_FILL}
              stroke={moving ? SELECTION_COLOR : tabletopSideColor(token.side)}
              strokeWidth={found ? 3 : moving ? 2 : 1.25}
              opacity={token.isDestroyed ? 0.75 : 1}
            />
            <SideGlyph side={token.side} plate={plate} />
            <text
              x={plate.textLeft}
              y={plate.height / 2}
              dominantBaseline="central"
              fontSize={plate.fontPx}
              fontWeight={700}
              fill={found ? tabletopSideColor(token.side) : TEXT_FILL}
              opacity={token.isDestroyed ? 0.7 : 1}
              aria-hidden="true"
            >
              {text}
              {liesProne(token) && (
                <tspan fill={PRONE_FILL}>{PRONE_WORD}</tspan>
              )}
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
            style={{ cursor: 'pointer' }}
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

export function TabletopLabels({
  children,
  viewerSide = GameSide.Player,
  tokens,
  projection,
  scale,
  visibleRect = null,
  targetUnitId = null,
  movementLookup = null,
  overlayKeepouts,
  publishFootprints = false,
}: ITabletopLabelsProps): React.ReactElement | null {
  const surface = useBattleSurface();
  const focus = surface?.focusedId;
  const shooting = !!surface?.shooting;
  // Short boards can lose all nearby slots to move prices or final shots.
  const hostedMovement = !!hostedMoverId(surface);
  const protectAll = !!surface?.finished || hostedMovement;
  // Closing Details can leave an off-centre pair below the usual name
  // threshold. Keep the same public names on the finished player board.
  const showPlayerNames =
    surface?.serverMode === 'hosted' &&
    (surface.finished
      ? !surface.spectating &&
        (surface.panel === 'details' || surface.panel === null)
      : surface.panel === 'details');
  const nearbyNames =
    !focus && !shooting && (hostedMovement || showPlayerNames);
  // In a shared movement overview even a teammate's plate can intercept
  // a destination. Search past the nearby rings for every visible name.
  const canFocus = focus || hostedMovement ? surface?.canFocus : undefined;
  const protectTaps =
    !!canFocus || !!(movementLookup?.size && overlayKeepouts?.length);
  const spacing = useTabletopSpacing();
  const miniatures = useBattleMiniatures();
  const occupied = useTabletopOccupied();
  const [group, setGroup] = useState<SVGGElement | null>(null);
  const measureText = useLabelTextMeasure(group);
  // The compact target uses sights on its miniature and a full name at the
  // top edge. A second name plate and leader can cover a neighbouring unit.
  const aimedId = shooting ? surface.aim?.intent.focusedTargetId : null;
  const visible = useMemo(() => labelledTokens(tokens), [tokens]);
  // A focused tag can move beyond two rings to keep the overview action
  // available. Hover never moves a tag.
  const keepouts = useMemo(
    () =>
      movementLookup
        ? movementChipKeepouts(
            visible.map((t) => t.position),
            movementLookup,
            projection.screen,
            scale,
            { rotationStep: projection.rotationStep, occupied, protectTaps },
          )
        : null,
    [visible, movementLookup, projection, scale, occupied, protectTaps],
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
      const priority = tabletopLabelPriority(token, focus);
      const name = names.get(token.unitId);
      const posture = liesProne(token) ? PRONE_WORD : '';
      return {
        id: token.unitId,
        anchor,
        priority,
        fullText: name ? name.full + posture : '',
        shortText: name ? name.short + posture : '',
        namesAllowed:
          scale >= LABEL_NAME_MIN_SCALE ||
          priority <= 3 ||
          posture !== '' ||
          (nearbyNames && showPlayerNames && !token.isDestroyed),
        interactive: canFocus?.(token.unitId),
        focused: focus === token.unitId,
        protectCosts:
          protectAll || ((protectTaps || shooting) && token.isSelected),
        model: tabletopLabelModelBounds(
          token,
          projection.rotationStep,
          miniatures.get(token.unitId)?.parts,
        ),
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
    const { placements, modelRects } = layoutTabletopScene(items, {
      scale,
      viewport,
      measureText,
      requireClearNames: shooting || nearbyNames,
      nearbyNames,
      keepouts: overlayKeepouts?.length
        ? [...overlayKeepouts, ...(keepouts ?? [])]
        : keepouts,
    });
    return { byId, names, anchors, placements, viewport, modelRects };
  }, [
    visible,
    projection,
    scale,
    visibleRect,
    spacing,
    miniatures,
    measureText,
    keepouts,
    overlayKeepouts,
    targetUnitId,
    protectTaps,
    protectAll,
    nearbyNames,
    showPlayerNames,
    shooting,
    focus,
    canFocus,
  ]);

  const footprints = useMemo(() => {
    if (!shooting && !publishFootprints) return null;
    return {
      viewport: model.viewport,
      occupied: [
        ...model.modelRects.values(),
        ...model.placements.filter((p) => p.id !== aimedId).map((p) => p.rect),
        ...(overlayKeepouts ?? []),
      ],
    };
  }, [model, aimedId, overlayKeepouts, shooting, publishFootprints]);
  const inverse = 1 / scale;
  /** Prone units whose tag is only an arrow, or hidden by the aim. */
  const loose = visible.filter((token) => {
    if (!liesProne(token)) return false;
    const own = model.placements.find(({ id }) => id === token.unitId);
    if (own && own.detail !== LabelDetail.Arrow && own.id !== aimedId)
      return false;
    const anchor = model.anchors.get(token.unitId)!;
    const tag = proneTagRect(scale);
    const rect = {
      x: anchor.x + tag.x * scale,
      y: anchor.y + tag.y * scale,
      width: tag.width * scale,
      height: tag.height * scale,
    };
    const others = [
      ...model.modelRects,
      ...model.placements.map((p) => [p.id, p.rect] as const),
    ];
    return !others.some(
      ([id, other]) => id !== token.unitId && rectsOverlap(other, rect),
    );
  });

  const labels = model.placements.length > 0 && scale > 0 && (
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
        if (!token || !name || !anchor || token.unitId === aimedId) return null;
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
                  viewerSide={viewerSide}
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
      {loose.map((token) => {
        const centre = projection.center(token.position);
        return (
          <g
            key={token.unitId}
            transform={`translate(${centre.x} ${centre.y})`}
          >
            <g
              transform={miniatureTransform(
                projection,
                spacing.get(token.unitId) ?? 0,
              )}
            >
              <ProneTag unitId={token.unitId} scale={scale} />
            </g>
          </g>
        );
      })}
    </g>
  );
  return (
    <TabletopFootprintsContext.Provider value={footprints}>
      {labels}
      {children}
    </TabletopFootprintsContext.Provider>
  );
}

export { TabletopHeadingTag } from './TabletopLabels.headingTag';
export type { ITabletopHeadingTagProps } from './TabletopLabels.headingTag';
