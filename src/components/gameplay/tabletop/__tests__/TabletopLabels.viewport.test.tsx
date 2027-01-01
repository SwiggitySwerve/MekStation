/**
 * Overhead tags against the camera's measured visible rect: geometry of the
 * rect itself, and real miniatures at the viewport edge at all six turns.
 */
import { render } from '@testing-library/react';
import React from 'react';

import type { IBattleMiniature } from '@/components/gameplay/battleMiniatures/types';
import type { IMechToken, IUnitToken } from '@/types/gameplay';

import { BattleMiniatureContext } from '@/components/gameplay/battleMiniatures/BattleMiniatureContext';
import {
  BattleSurface,
  type IBattleSurface,
} from '@/components/gameplay/compactBattle/BattleSurface';
import { MapHeadingPlates } from '@/components/gameplay/HexMapDisplay/HexMapDisplay.tabletop';
import {
  TabletopProjectionContext,
  TabletopScaleContext,
  TabletopVisibleRectContext,
  tabletopVisibleRect,
} from '@/components/gameplay/HexMapDisplay/TabletopContext';
import { createTabletopProjection } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { buildMapViewBox } from '@/components/gameplay/HexMapDisplay/useMapInteraction.camera';
import { WeightClass } from '@/types/enums/WeightClass';
import {
  Facing,
  GameSide,
  MovementType,
  TokenUnitType,
} from '@/types/gameplay';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { coordToKey, hexesInRange } from '@/utils/gameplay/hexMath';

import type { ILabelRect } from '../labelLayout';

import { movementChipKeepouts } from '../labelKeepouts';
import { LabelDetail, LabelSlot, rectsOverlap } from '../labelLayout';
import {
  MechPartGroup,
  MechPartMaterial,
  type IMechPart,
} from '../mechKitParts';
import { MechPosture } from '../mechMesh';
import { sculptPalette } from '../mechPalette';
import { TabletopLabels } from '../TabletopLabels';
import { tabletopLabelModelBounds } from '../TabletopLabels.modelBounds';

const LIGHT_ARTIST_PARTS: readonly IMechPart[] = [
  {
    id: 'artist-light-hull',
    assetId: 'stinger-stg-3r',
    material: MechPartMaterial.Armor,
    group: MechPartGroup.Upper,
    center: [0, 0, 26],
    size: [14, 12, 52],
    bevel: 1,
  },
];

const LIGHT_MINIATURES: ReadonlyMap<string, IBattleMiniature> = new Map([
  [
    'stinger',
    {
      parts: LIGHT_ARTIST_PARTS,
      pose: { headingSteps: 0, twistSteps: 0, posture: MechPosture.Standing },
      palette: sculptPalette(GameSide.Opponent, false),
    },
  ],
  [
    'wasp',
    {
      parts: LIGHT_ARTIST_PARTS,
      pose: { headingSteps: 0, twistSteps: 0, posture: MechPosture.Standing },
      palette: sculptPalette(GameSide.Opponent, false),
    },
  ],
]);

const hexes = [
  { q: 0, r: 0 },
  { q: -1, r: 1 },
  { q: 14, r: -7 },
];

function mech(overrides: Partial<IMechToken>): IUnitToken {
  return {
    unitType: TokenUnitType.Mech,
    unitId: 'u',
    name: 'Stinger STG-3R',
    designation: 'STG-3R',
    side: GameSide.Opponent,
    position: { q: 0, r: 0 },
    facing: Facing.South,
    weightClass: WeightClass.LIGHT,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    ...overrides,
  } as IUnitToken;
}

/** Absolute CSS-px rect of every drawn tag, from the rendered transforms. */
function drawnTags(
  container: HTMLElement,
  anchors: ReadonlyMap<string, { x: number; y: number }>,
) {
  return Array.from(
    container.querySelectorAll('[data-testid="tabletop-label"]'),
  ).map((tag) => {
    const id = tag.getAttribute('data-unit-id')!;
    const move = tag.querySelector(':scope > g[transform^="translate"]')!;
    const [dx, dy] = move
      .getAttribute('transform')!
      .match(/-?\d+(?:\.\d+)?/g)!
      .map(Number);
    const plate = move.querySelector(':scope > rect');
    const well = Number(tag.getAttribute('data-well-size'));
    const anchor = anchors.get(id)!;
    return {
      id,
      slot: tag.getAttribute('data-slot'),
      detail: tag.getAttribute('data-detail'),
      rect: {
        x: anchor.x + dx,
        y: anchor.y + dy,
        width: plate ? Number(plate.getAttribute('width')) : well,
        height: plate ? Number(plate.getAttribute('height')) : well,
      },
    };
  });
}

const within = (rect: ILabelRect, view: ILabelRect) =>
  rect.x >= view.x &&
  rect.y >= view.y &&
  rect.x + rect.width <= view.x + view.width &&
  rect.y + rect.height <= view.y + view.height;

describe('tabletopVisibleRect (camera owner geometry)', () => {
  const viewBox = buildMapViewBox(hexagonOf(8));
  const viewportSize = { width: 1660, height: 750 };
  const fit = Math.min(
    viewportSize.width / viewBox.width,
    viewportSize.height / viewBox.height,
  );

  it.each([
    [1, { x: 0, y: 0 }],
    [1.44, { x: 0, y: 0 }],
    [1.44, { x: 120, y: -80 }],
    [2.5, { x: -300, y: 210 }],
  ])('spans the whole letterboxed viewport at zoom %p, pan %p', (zoom, pan) => {
    const rect = tabletopVisibleRect({ pan, viewBox, zoom, viewportSize })!;
    const scale = fit * zoom;
    // Exactly the measured viewport in CSS px, on both axes (letterbox).
    expect(rect.width * scale).toBeCloseTo(viewportSize.width, 6);
    expect(rect.height * scale).toBeCloseTo(viewportSize.height, 6);
    // Centred on the camera: pan is in screen px at zoom 1 fit units.
    expect(rect.x + rect.width / 2).toBeCloseTo(
      viewBox.x + viewBox.width / 2 - pan.x / zoom,
      6,
    );
    expect(rect.y + rect.height / 2).toBeCloseTo(
      viewBox.y + viewBox.height / 2 - pan.y / zoom,
      6,
    );
  });

  it('is null until the viewport is measured', () => {
    expect(
      tabletopVisibleRect({
        pan: { x: 0, y: 0 },
        viewBox,
        zoom: 1,
        viewportSize: null,
      }),
    ).toBeNull();
  });
});

describe('TabletopLabels at the viewport edge', () => {
  const scale = 1.4;

  it.each([0, 1, 2, 3, 4, 5])(
    'keeps the top-edge Stinger plate on screen at camera turn %p',
    (step) => {
      const projection = createTabletopProjection(hexes, new Map(), step as 0);
      const stinger = mech({ unitId: 'stinger' });
      const wasp = mech({
        unitId: 'wasp',
        name: 'Wasp WSP-1A',
        designation: 'WSP-1A',
        position: { q: -1, r: 1 },
      });
      const far = mech({
        unitId: 'far',
        name: 'Wolverine WVR-6R',
        side: GameSide.Player,
        position: { q: 14, r: -7 },
      });
      const anchors = new Map(
        [stinger, wasp, far].map((t) => {
          const p = projection.screen(t.position);
          return [t.unitId, { x: p.x * scale, y: p.y * scale }] as const;
        }),
      );
      const head =
        anchors.get('stinger')!.y +
        tabletopLabelModelBounds(stinger, step, LIGHT_ARTIST_PARTS).top * scale;
      // Visible rect: top edge 4 CSS px over the Stinger's head, 800 x 500
      // CSS px around it; the far unit lies wholly outside at every turn.
      const sx = anchors.get('stinger')!.x;
      const view: ILabelRect = {
        x: sx - 400,
        y: head - 4,
        width: 800,
        height: 500,
      };
      const farAt = anchors.get('far')!;
      const farOut =
        farAt.x + 40 * scale < view.x ||
        farAt.x - 40 * scale > view.x + view.width ||
        farAt.y + 20 * scale < view.y ||
        farAt.y - 70 * scale > view.y + view.height;
      expect(farOut).toBe(true);
      const visibleRect = {
        x: view.x / scale,
        y: view.y / scale,
        width: view.width / scale,
        height: view.height / scale,
      };

      // Without the visible rect (pre-fix): the head plate is cut by the edge.
      const before = drawnTags(
        render(
          <BattleMiniatureContext.Provider value={LIGHT_MINIATURES}>
            <svg>
              <TabletopLabels
                tokens={[stinger]}
                projection={projection}
                scale={scale}
              />
            </svg>
          </BattleMiniatureContext.Provider>,
        ).container,
        anchors,
      );
      expect(within(before.find((t) => t.id === 'stinger')!.rect, view)).toBe(
        false,
      );

      const tags = drawnTags(
        render(
          <BattleMiniatureContext.Provider value={LIGHT_MINIATURES}>
            <svg>
              <TabletopLabels
                tokens={[stinger, wasp, far]}
                projection={projection}
                scale={scale}
                visibleRect={visibleRect}
              />
            </svg>
          </BattleMiniatureContext.Provider>,
        ).container,
        anchors,
      );
      expect(tags.map((t) => t.id).sort()).toEqual(['stinger', 'wasp']);
      for (const tag of tags) expect(within(tag.rect, view)).toBe(true);
      const tag = tags.find((t) => t.id === 'stinger')!;
      expect(tag.detail).not.toBe(LabelDetail.Arrow);
      expect([
        LabelSlot.Above,
        LabelSlot.AboveLeft,
        LabelSlot.AboveRight,
      ]).not.toContain(tag.slot);
    },
  );
});

it('keeps the acting Atlas name clear of prices and reachable centres in a 568 by 320 overview', () => {
  const actor = mech({
    unitId: 'atlas',
    name: 'Atlas AS7-D',
    designation: 'AS7-D',
    weightClass: WeightClass.ASSAULT,
    side: GameSide.Player,
    isSelected: true,
  });
  const cells = hexesInRange(actor.position, 3);
  const projection = createTabletopProjection(cells, new Map(), 0);
  const moves = new Map(
    cells
      .filter(({ q, r }) => q || r)
      .map((hex) => {
        const movement = {
          hex,
          reachable: true,
          mpCost: 2,
          movementType: MovementType.Walk,
        };
        return [coordToKey(hex), { movement }] as const;
      }),
  );
  const surface = {
    activeId: actor.unitId,
    movementActor: actor.unitId,
    phone: true,
    canFocus: () => true,
  } as unknown as IBattleSurface;
  // The two cells directly behind the miniature land near (306,147)
  // and (336,161). Its usual head slot would intercept both taps.
  const scale = 0.5;
  const view = { x: -336, y: -187, width: 568, height: 320 };
  const { container, getByRole } = render(
    <BattleSurface.Provider value={surface}>
      <svg>
        <TabletopLabels
          tokens={[actor]}
          scale={scale}
          projection={projection}
          movementLookup={moves}
          visibleRect={{
            x: view.x / scale,
            y: view.y / scale,
            width: view.width / scale,
            height: view.height / scale,
          }}
          overlayKeepouts={[{ x: 88, y: -58, width: 136, height: 136 }]}
        />
      </svg>
    </BattleSurface.Provider>,
  );
  expect(getByRole('button', { name: /Focus on Atlas/ })).toBeTruthy();
  const [tag] = drawnTags(container, new Map([[actor.unitId, { x: 0, y: 0 }]]));
  expect(tag.detail).toBe(LabelDetail.Full);
  expect(within(tag.rect, view)).toBe(true);
  const targets = movementChipKeepouts(
    [actor.position],
    moves,
    projection.screen,
    scale,
    {
      rotationStep: 0,
      occupied: new Set(),
      protectTaps: true,
    },
  );
  expect(targets.length).toBeGreaterThanOrEqual(moves.size);
  expect(targets.filter((target) => rectsOverlap(target, tag.rect))).toEqual(
    [],
  );
});

describe('MapHeadingPlates', () => {
  it('passes the board visible rect through to the tags', () => {
    const scale = 1.4;
    const projection = createTabletopProjection(hexes, new Map(), 0);
    const stinger = mech({ unitId: 'stinger' });
    const far = mech({ unitId: 'far', position: { q: 14, r: -7 } });
    const at = projection.screen(stinger.position);
    const top = at.y + tabletopLabelModelBounds(stinger, 0).top - 3 / scale;
    const visibleRect = { x: at.x - 300, y: top, width: 600, height: 300 };
    const { container } = render(
      <TabletopProjectionContext.Provider value={projection}>
        <TabletopScaleContext.Provider value={scale}>
          <TabletopVisibleRectContext.Provider value={visibleRect}>
            <svg>
              <MapHeadingPlates tokens={[stinger, far]} moving={new Map()} />
            </svg>
          </TabletopVisibleRectContext.Provider>
        </TabletopScaleContext.Provider>
      </TabletopProjectionContext.Provider>,
    );
    const tags = Array.from(
      container.querySelectorAll('[data-testid="tabletop-label"]'),
    );
    expect(tags.map((t) => t.getAttribute('data-unit-id'))).toEqual([
      'stinger',
    ]);
    expect(tags[0].getAttribute('data-slot')).not.toBe(LabelSlot.Above);
  });
});
