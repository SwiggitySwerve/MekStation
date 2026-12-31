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

import {
  isTokenVisibleToViewer,
  withholdUnmarkedFogTokens,
} from '@/components/gameplay/fogVisibility';
import {
  TabletopFootprintsContext,
  useTabletopOccupied,
  useTabletopSpacing,
} from '@/components/gameplay/HexMapDisplay/TabletopContext';
import { tabletopHeadingDegrees } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { GameSide, TokenUnitType } from '@/types/gameplay';

import { useBattleMiniatures } from '../battleMiniatures/BattleMiniatureContext';
import { useBattleSurface } from '../compactBattle/BattleSurface';
import { overviewMoverId } from '../HexMapDisplay/unitFocus';
import {
  findBattleArmorPassengerHost,
  isBattleArmorPassengerToken,
} from '../UnitToken/BattleArmorPassengerBadges';
import { ProneTag, proneTagRect } from '../UnitToken/TokenStatusMarkers';
import {
  movementReservations,
  projectionBadgeKeepouts,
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
  type ILabelRect,
} from './labelLayout';
import { LABEL_PLATE_COMPACT as compact, plateWidth } from './labelMetrics';
import { deriveLabelNames } from './labelNames';
import {
  SLOT_ORDER,
  slotRect,
  offsetRect,
  rectInside,
  modelBox,
} from './labelSlots';
import { useLabelTextMeasure } from './labelTextMeasure';
import { PLATE_FILL } from './TabletopLabels.markers';
import { tabletopLabelModelBounds } from './TabletopLabels.modelBounds';
import { liesProne, PRONE_WORD, TabletopTag } from './TabletopLabels.tag';
import { miniatureTransform } from './tabletopSpacing';
import {
  FeedbackText,
  feedbackText,
  StatusIcons,
  statusWidth,
  TagFeedback,
} from './TagFeedback';

export interface ITabletopLabelsProps {
  readonly children?: React.ReactNode;
  readonly renderUnderlay?: (replaced?: ReadonlySet<string>) => React.ReactNode;
  /** Null for a neutral spectator. A seat sees its own side in blue. */
  readonly viewerSide?: GameSide | null;
  readonly tokens: readonly IUnitToken[];
  /** A moving piece has no stationary name, but can still take a hit. */
  readonly feedbackTokens?: readonly IUnitToken[];
  readonly projection: ITabletopProjection | null;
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
  readonly windows?: readonly ILabelRect[];
  /**
   * Publish the drawn plates, models and keep-outs to `children` through
   * TabletopFootprintsContext outside shooting too. Shooting always does.
   */
  readonly publishFootprints?: boolean;
}

export { tabletopLabelPriority } from './labelLayout';

/** Tokens that get a tag: visible to the viewer and standing on the map. */
export function labelledTokens(
  tokens: readonly IUnitToken[],
  fogOfWar = false,
): readonly IUnitToken[] {
  // Fog guard first: nothing else on a token is read until it passes.
  return withholdUnmarkedFogTokens(tokens, fogOfWar)
    .filter((token) => isTokenVisibleToViewer(token))
    .filter(
      (token) =>
        !(token.unitType === TokenUnitType.BattleArmor && token.mountedOn),
    );
}

export { tabletopLabelAccessibleName } from './TabletopLabels.tag';

export function TabletopLabels({
  children,
  renderUnderlay,
  viewerSide = GameSide.Player,
  tokens,
  feedbackTokens = tokens,
  projection,
  scale,
  visibleRect = null,
  targetUnitId = null,
  movementLookup = null,
  overlayKeepouts,
  windows,
  publishFootprints = false,
}: ITabletopLabelsProps): React.ReactElement | null {
  const surface = useBattleSurface();
  const feedback = React.useContext(TagFeedback);
  const focus = surface?.focusedId;
  const shooting = !!surface?.shooting;
  // Keep phone and shared movement labels clear of reachable hex costs.
  // The active unit's plate uses its selection colour on both layouts.
  const active = surface?.activeId;
  const finished = !!surface?.finished;
  const liveTurn = !finished && !!(active || focus);
  const movingId = overviewMoverId(surface);
  const movementOverview = !!movingId;
  // The turn list can cover a neighbour's normal name slot even when
  // the camera has already moved the miniature clear of the list.
  const roster = surface?.panel === 'roster';
  // The guided viewer has no live orders. Its damage and heat windows
  // still need a clear edge when a crowded map falls back to shorter tags.
  const viewerPanel = !surface && !!windows?.length;
  const protectAll = finished || movementOverview || roster;
  // Closing Details can leave an off-centre pair below the usual name
  // threshold. Keep the same public names on the finished player board.
  const showPlayerNames =
    surface?.serverMode === 'hosted' &&
    (finished ? !surface.spectating : surface.panel === 'details');
  const nearbyNames =
    !focus && !shooting && (movementOverview || showPlayerNames || roster);
  // In a movement overview even a teammate's plate can intercept
  // a destination. Search past the nearby rings for every visible name.
  const canFocus = focus || movementOverview ? surface?.canFocus : undefined;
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
  // A unit may stand on a wreck: the hex then carries the unit's name alone.
  const plated = useMemo(
    () =>
      visible.filter(
        (wreck) =>
          !wreck.isDestroyed ||
          !visible.some(
            (other) =>
              !other.isDestroyed &&
              other.position.q === wreck.position.q &&
              other.position.r === wreck.position.r,
          ),
      ),
    [visible],
  );
  // Only the unfocused shared mover can take the place of a neighbouring
  // price. A focused plate must keep every cost clear.
  const sharedMover =
    !focus && !shooting && surface?.serverMode === 'hosted' ? movingId : null;
  const reservations = useMemo(() => {
    if (!projection || !movementLookup?.size) return null;
    const centres = visible.map((t) => t.position);
    const actor = sharedMover
      ? visible.find((t) => t.unitId === sharedMover)
      : undefined;
    const { chips, nearbyPrices } = movementReservations(
      centres,
      movementLookup,
      projection.screen,
      scale,
      {
        rotationStep: projection.rotationStep,
        occupied,
        protectTaps,
      },
      actor?.position,
    );
    if (shooting)
      chips.push(
        ...projectionBadgeKeepouts(
          centres,
          movementLookup,
          projection.screen,
          scale,
        ),
      );
    return { chips, nearbyPrices };
  }, [
    sharedMover,
    visible,
    movementLookup,
    projection,
    scale,
    occupied,
    protectTaps,
    shooting,
  ]);
  const model = useMemo(() => {
    if (!projection) return null;
    const names = deriveLabelNames(visible);
    const byId = new Map(visible.map((token) => [token.unitId, token]));
    const anchors = new Map<string, { x: number; y: number }>();
    const items: ILabelLayoutItem[] = plated.map((token) => {
      const screen = projection.screen(token.position);
      const anchor = {
        x: (screen.x + (spacing.get(token.unitId) ?? 0)) * scale,
        y: screen.y * scale,
      };
      anchors.set(token.unitId, anchor);
      const priority = tabletopLabelPriority(token, focus, active);
      const name = names.get(token.unitId);
      const reading = feedback.get(token.unitId);
      const posture =
        (liesProne(token) ? PRONE_WORD : '') + feedbackText(reading);
      return {
        id: token.unitId,
        nearbyPrices:
          token.unitId === sharedMover ? reservations?.nearbyPrices : undefined,
        anchor,
        reading: !!reading,
        statusWidth: statusWidth(reading),
        priority: reading ? Math.min(priority, 2) : priority,
        fullText: name ? name.full + posture : '',
        // In firing, the controls already identify the shooter and target.
        // Keep their map names whole or use the local heading arrow.
        shortText: name && !shooting ? name.short + posture : '',
        namesAllowed:
          scale >= LABEL_NAME_MIN_SCALE ||
          priority <= 3 ||
          posture !== '' ||
          !!reading ||
          (nearbyNames && showPlayerNames),
        interactive: canFocus?.(token.unitId),
        focused: focus === token.unitId,
        protectCosts:
          !!reading ||
          protectAll ||
          ((protectTaps || shooting) && token.isSelected),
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
    const overlays = overlayKeepouts ?? [];
    const keepouts = reservations?.chips;
    const obstacles = keepouts?.length ? [...overlays, ...keepouts] : overlays;
    // The shared mover can displace nearby prices only in its final
    // placement pass, which also reserves the destination taps.
    const controls = movementOverview ? obstacles : overlays;
    const { placements, modelRects } = layoutTabletopScene(items, {
      scale,
      viewport,
      measureText,
      requireClearNames: shooting || nearbyNames || roster || viewerPanel,
      nearbyNames,
      windows,
      finished,
      controls: liveTurn ? controls : undefined,
      keepouts: obstacles,
    });
    return { byId, names, anchors, placements, viewport, modelRects };
  }, [
    visible,
    plated,
    feedback,
    projection,
    scale,
    visibleRect,
    spacing,
    miniatures,
    measureText,
    reservations,
    sharedMover,
    overlayKeepouts,
    windows,
    targetUnitId,
    protectTaps,
    protectAll,
    nearbyNames,
    showPlayerNames,
    finished,
    liveTurn,
    movementOverview,
    active,
    roster,
    viewerPanel,
    shooting,
    focus,
    canFocus,
  ]);

  const reviewing =
    surface?.panel === 'log' &&
    (finished || surface.spectating || feedback.size > 0);
  const footprints = useMemo(() => {
    if (!model || (!shooting && !reviewing && !publishFootprints)) return null;
    return {
      viewport: model.viewport,
      occupied: [
        ...model.modelRects.values(),
        ...model.placements.filter((p) => p.id !== aimedId).map((p) => p.rect),
        ...(overlayKeepouts ?? []),
      ],
    };
  }, [model, aimedId, overlayKeepouts, shooting, reviewing, publishFootprints]);
  // Keep the same React tree in 2D so switching views mid-volley does not
  // restart the tokens or discard an effect that is already playing.
  const layers = (labels?: React.ReactNode) => (
    <TabletopFootprintsContext.Provider value={footprints}>
      {renderUnderlay?.(
        model?.placements.find((p) => p.id === sharedMover)?.replacedPrices,
      )}
      {/* A neighbour's heading can share a corner with the sights. Shot
          numbers already use the plate footprints to find a clear spot. */}
      {!shooting && labels}
      {children}
      {shooting && labels}
    </TabletopFootprintsContext.Provider>
  );
  if (!model || !projection) return layers();
  const inverse = 1 / scale;
  /** Prone units whose tag is only an arrow, or hidden by the aim. */
  const loose = plated.filter((token) => {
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

  // Consume only readings actually drawn on a name. The remainder belongs
  // above the figures. This is local to this render, never published back.
  const pending = new Map(feedback);
  const labels = model.placements.length > 0 && scale > 0 && (
    <g ref={setGroup} data-testid="tabletop-labels" pointerEvents="none">
      {model.placements.map((placement) => {
        const token = model.byId.get(placement.id);
        const name = model.names.get(placement.id);
        const anchor = model.anchors.get(placement.id);
        if (!token || !name || !anchor || token.unitId === aimedId) return null;
        if (placement.plate && placement.detail !== LabelDetail.Arrow)
          pending.delete(placement.id);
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
                  moving={!!token.isSelected && movingId === token.unitId}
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
  if (!pending.size || scale <= 0) return layers(labels);

  const occupiedRects = [
    ...model.modelRects.values(),
    ...model.placements.map((p) => p.rect),
    ...(overlayKeepouts ?? []),
  ];
  const readings = feedbackTokens.map((token) => {
    if (!isTokenVisibleToViewer(token)) return null;
    const value = pending.get(token.unitId);
    if (!value) return null;
    const piece =
      (isBattleArmorPassengerToken(token) &&
        findBattleArmorPassengerHost(token, feedbackTokens)) ||
      token;
    if (!isTokenVisibleToViewer(piece)) return null;
    const dx = spacing.get(piece.unitId) ?? 0;
    const screen = projection.screen(piece.position);
    const anchor = { x: (screen.x + dx) * scale, y: screen.y * scale };
    const body = modelBox(
      tabletopLabelModelBounds(
        piece,
        projection.rotationStep,
        miniatures.get(piece.unitId)?.parts,
      ),
      scale,
    );
    const text = feedbackText(value).trim();
    const width =
      2 * compact.rightPad +
      statusWidth(value) +
      (text
        ? plateWidth(text, compact, measureText) -
          compact.textLeft -
          compact.rightPad
        : 0);
    const slots = SLOT_ORDER.map((slot) =>
      offsetRect(
        slotRect(slot, width, compact.height, body, compact.rightPad),
        anchor,
      ),
    );
    const fits = slots.filter(
      (rect) => !model.viewport || rectInside(rect, model.viewport),
    );
    const rect =
      fits.find((r) => !occupiedRects.some((o) => rectsOverlap(o, r))) ??
      fits.at(-1) ??
      slots.at(-1)!;
    occupiedRects.push(rect);
    const centre = projection.center(piece.position);
    return (
      <g
        key={token.unitId}
        data-testid="loose-feedback"
        data-unit-id={token.unitId}
        pointerEvents="none"
        transform={`translate(${centre.x} ${centre.y}) ${miniatureTransform(projection, dx)} scale(${inverse}) translate(${rect.x - anchor.x} ${rect.y - anchor.y})`}
      >
        <rect
          width={width}
          height={compact.height}
          rx={compact.radius}
          fill={PLATE_FILL}
        />
        <text
          x={compact.rightPad}
          y={compact.height / 2}
          dominantBaseline="central"
          fontSize={compact.fontPx}
          fontWeight={700}
        >
          <FeedbackText value={value} />
        </text>
        <StatusIcons
          value={value}
          right={width - compact.rightPad}
          height={compact.height}
        />
      </g>
    );
  });
  return layers(
    <>
      {labels}
      {readings}
    </>,
  );
}
