/**
 * What is drawn on a wide map, where hexes stand on a point: each layer has to
 * hand the heading on to the geometry that `wideBoardLevel.test.tsx` holds.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IHexCoordinate, IHexTerrain, IMechToken } from '@/types/gameplay';

import { TerrainPreset } from '@/types/encounter';
import { WeightClass } from '@/types/enums/WeightClass';
import { Facing, GameSide, TokenUnitType } from '@/types/gameplay';
import { coordToKey, hexNeighbors } from '@/utils/gameplay/hexMath';
import { RECTANGLE_SIZES } from '@/utils/gameplay/mapRadii';

import { DeploymentZonePreview } from '../../DeploymentZonePreview';
import { Minimap } from '../../minimap/Minimap';
import { minimapBoundsOf, worldBoundsOf } from '../../minimap/minimapGeometry';
import { FiringArcOverlay } from '../../overlays/FiringArcOverlay';
import {
  type IMechPart,
  MechPartGroup,
  MechPartMaterial,
} from '../../tabletop/mechKitParts';
import { MechPosture, measureMechModelBounds } from '../../tabletop/mechMesh';
import { tabletopLabelModelBounds } from '../../tabletop/TabletopLabels.modelBounds';
import { TabletopMech } from '../../tabletop/TabletopMech';
import { tabletopWedge } from '../../tabletop/TabletopMech.base';
import { tabletopMiniature } from '../../tabletop/tabletopMiniature';
import { tabletopLitEdges } from '../../tabletop/TabletopTile.model';
import { HexMapDisplay } from '../HexMapDisplay';
import { homeHeading } from '../projection';
import {
  TabletopOccupiedContext,
  TabletopProjectionContext,
} from '../TabletopContext';
import {
  createTabletopProjection,
  projectTabletopVertex,
  tabletopFrontNeighbours,
} from '../tabletopProjection';
import { stubSizerFromMount } from './mapViewport.test-helpers';

const WIDE = RECTANGLE_SIZES.wide;
const HOME = homeHeading(WIDE);
const ORIGIN = { q: 0, r: 0 };
const AROUND = hexNeighbors(ORIGIN);
const SMALL = [ORIGIN, ...AROUND];
const FRONT = tabletopFrontNeighbours(ORIGIN, HOME);
const TOKEN: IMechToken = {
  unitId: 'wasp',
  name: 'Wasp WSP-1A',
  side: GameSide.Player,
  position: ORIGIN,
  facing: Facing.North,
  isSelected: false,
  isValidTarget: false,
  isDestroyed: false,
  designation: 'WSP-1A',
  unitType: TokenUnitType.Mech,
  weightClass: WeightClass.LIGHT,
};
const raised = (hex: IHexCoordinate, elevation: number) =>
  new Map<string, IHexTerrain>([
    [coordToKey(hex), { coordinate: hex, elevation, features: [] }],
  ]);

describe('a unit on a wide map', () => {
  const draw = (
    token: IMechToken,
    projection: ReturnType<typeof createTabletopProjection>,
    occupied: readonly string[] = [],
  ) =>
    render(
      <svg>
        <TabletopOccupiedContext.Provider value={new Set(occupied)}>
          <TabletopMech
            token={token}
            projection={projection}
            destroyed={false}
          />
        </TabletopOccupiedContext.Provider>
      </svg>,
    ).container;
  const wedgeOf = (container: HTMLElement) =>
    container
      .querySelector('polygon[data-testid="tabletop-mech-wedge"]')!
      .getAttribute('points');
  const pointsOf = (wedge: ReturnType<typeof tabletopWedge>) =>
    wedge.map(({ x, y }) => `${x},${y}`).join(' ');
  const { radius } = tabletopMiniature(TOKEN);
  /** Toward the right one of the two hexes in front. */
  const facing = AROUND.findIndex(
    (hex) => coordToKey(hex) === coordToKey(FRONT[0]!),
  ) as Facing;

  it('has its base cut for each half beside higher ground', () => {
    const container = draw(
      TOKEN,
      createTabletopProjection(SMALL, raised(FRONT[0]!, 2), HOME),
    );
    expect(container.querySelector('clipPath polygon')).not.toBeNull();
  });

  it('keeps its front marker off a higher hex beside the lowest corner', () => {
    const projection = createTabletopProjection(
      SMALL,
      raised(FRONT[0]!, 2),
      HOME,
    );
    const marker = (onPoint: boolean) =>
      pointsOf(
        tabletopWedge(
          radius,
          HOME + facing,
          projection.baseClearance(ORIGIN),
          false,
          onPoint,
        ),
      );
    expect(marker(true)).not.toBe(marker(false));
    expect(wedgeOf(draw({ ...TOKEN, facing }, projection))).toBe(marker(true));
  });

  it('draws its front marker back from a unit it faces there', () => {
    const projection = createTabletopProjection(SMALL, new Map(), HOME);
    const alone = wedgeOf(draw({ ...TOKEN, facing }, projection));
    const facedKey = coordToKey(FRONT[0]!);
    expect(
      wedgeOf(draw({ ...TOKEN, facing }, projection, [facedKey])),
    ).not.toBe(alone);
    // The other hex in front is not the one it faces.
    const other = coordToKey(FRONT[1]!);
    expect(wedgeOf(draw({ ...TOKEN, facing }, projection, [other]))).toBe(
      alone,
    );
  });
});

it('leaves out the arc mark behind a unit in either hex in front', () => {
  const marks = (occupied: readonly string[]) => {
    const { container, unmount } = render(
      <svg>
        <TabletopProjectionContext.Provider
          value={createTabletopProjection(SMALL, new Map(), HOME)}
        >
          <TabletopOccupiedContext.Provider value={new Set(occupied)}>
            <FiringArcOverlay
              unit={{
                unitId: 'far',
                coord: { q: 0, r: 3 },
                facing: Facing.North,
                prone: false,
              }}
              hexes={SMALL}
              maxRange={12}
            />
          </TabletopOccupiedContext.Provider>
        </TabletopProjectionContext.Provider>
      </svg>,
    );
    const found = container.querySelector(
      '[data-testid^="firing-arc-shape-"][data-testid$="-0,0"]',
    );
    unmount();
    return found !== null;
  };
  expect(marks(['9,9'])).toBe(true);
  for (const hex of FRONT) expect(marks([coordToKey(hex)])).toBe(false);
});

it('lights the edges on the upper left and shades those opposite', () => {
  const { lit, shaded } = tabletopLitEdges(HOME);
  const turned = (edge: number) => (edge + HOME) % 6;
  // Three edges face the light, which comes from straight between 3 and 4.
  expect(lit.map(turned).sort()).toEqual([2.5, 3.5, 4.5]);
  expect(shaded.map(turned).sort()).toEqual([0.5, 1.5, 5.5]);
});

it('outlines the hex under the pointer as it stands on the setup picture', () => {
  render(<DeploymentZonePreview size={WIDE} preset={TerrainPreset.Clear} />);
  const hex = screen.getByTestId('hex-1--1');
  fireEvent.mouseEnter(hex);
  const ground = hex.matches('polygon') ? hex : hex.querySelector('polygon')!;
  expect(screen.getByTestId('inspected-outline')).toHaveAttribute(
    'points',
    ground.getAttribute('points'),
  );
});

it('keeps a label clear of a tall figure at every heading of the map', () => {
  // It stands off the middle toward a corner of the hex, so only a half turn
  // brings it straight to the back, where it reaches highest.
  const post: IMechPart = {
    id: 'post',
    material: MechPartMaterial.Armor,
    group: MechPartGroup.Upper,
    center: [10, 17.3, 60],
    size: [1, 1, 20],
    bevel: 0,
  };
  const reserved = (step: number) =>
    tabletopLabelModelBounds(TOKEN, step, [post]);
  const highest = (from: number) =>
    Math.min(
      ...[0, 1, 2, 3, 4, 5].map(
        (turn) =>
          measureMechModelBounds(
            [post],
            {
              headingSteps: from + turn,
              twistSteps: 0,
              posture: MechPosture.Standing,
            },
            projectTabletopVertex,
          ).minY,
      ),
    );
  expect(highest(0.5)).toBeLessThan(highest(0) - 0.3);
  expect(reserved(HOME).top).toBeLessThanOrEqual(highest(0.5));
  // A hexagon keeps the room it had, whichever map was measured first.
  expect(reserved(0).top).toBeGreaterThan(highest(0.5));
});

// The box of the flat view differs from that of the raised ones on a long map only.
it('shows on the minimap of a long map what the flat view shows', () => {
  const LONG = RECTANGLE_SIZES.long;
  stubSizerFromMount(() => ({ width: 1440, height: 800 }));
  const zoom = 6;
  render(
    <HexMapDisplay
      mapId="long"
      size={LONG}
      tokens={[]}
      selectedHex={null}
      projectionMode="topDown"
      overlayChildren={
        <Minimap
          size={LONG}
          tokens={[]}
          camera={{ zoom, pan: { x: 0, y: 0 } }}
          onCenterAt={jest.fn()}
          onDragPan={jest.fn()}
        />
      }
    />,
  );
  const width = (testId: string) =>
    Number(screen.getByTestId(testId).getAttribute('width'));
  const [flat, raisedView] = [worldBoundsOf(LONG, 'flat'), worldBoundsOf(LONG)];
  expect(flat.width).not.toBeCloseTo(raisedView.width, 0);
  expect(width('minimap-viewport-rect') / width('minimap-svg')).toBeCloseTo(
    flat.width / zoom / minimapBoundsOf(LONG, homeHeading(LONG)).width,
    3,
  );
  jest.restoreAllMocks();
});
