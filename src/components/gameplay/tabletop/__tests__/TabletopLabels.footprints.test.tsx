/**
 * Foreground annotations read the plates and silhouettes the map drew.
 * Shooting always publishes them; any other board must opt in.
 */
import { render } from '@testing-library/react';
import React, { useContext } from 'react';

import type { IUnitToken } from '@/types/gameplay';

import { TabletopFootprintsContext } from '@/components/gameplay/HexMapDisplay/TabletopContext';
import { createTabletopProjection } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { Facing, GameSide, TokenUnitType } from '@/types/gameplay';

import {
  BattleSurface,
  type IBattleSurface,
} from '../../compactBattle/BattleSurface';
import { TabletopLabels } from '../TabletopLabels';

const projection = createTabletopProjection(
  [
    { q: 0, r: 0 },
    { q: 1, r: 0 },
    { q: 3, r: 0 },
  ],
  new Map(),
  0,
);

function mech(unitId: string, q: number, name: string): IUnitToken {
  return {
    unitType: TokenUnitType.Mech,
    unitId,
    name,
    designation: name,
    side: GameSide.Player,
    position: { q, r: 0 },
    facing: Facing.North,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
  };
}

const TOKENS = [mech('a', 0, 'Halyard'), mech('b', 3, 'Sorrel')];
const VISIBLE = { x: -200, y: -200, width: 600, height: 400 };
const HUD = [{ x: 300, y: -100, width: 44, height: 44 }];

type Published = React.ContextType<typeof TabletopFootprintsContext>;

function publishedBy(
  props: { publishFootprints?: boolean },
  scale: number,
  surface?: IBattleSurface,
): Published {
  let seen: Published | undefined;
  function Probe() {
    seen = useContext(TabletopFootprintsContext);
    return null;
  }
  const labels = (
    <svg>
      <TabletopLabels
        tokens={TOKENS}
        projection={projection}
        scale={scale}
        visibleRect={VISIBLE}
        overlayKeepouts={HUD}
        {...props}
      >
        <Probe />
      </TabletopLabels>
    </svg>
  );
  const { unmount } = render(
    surface ? (
      <BattleSurface.Provider value={surface}>{labels}</BattleSurface.Provider>
    ) : (
      labels
    ),
  );
  unmount();
  expect(seen).not.toBeUndefined();
  return seen!;
}

describe('TabletopLabels footprint publishing', () => {
  it('publishes nothing to an ordinary board', () => {
    expect(publishedBy({}, 1)).toBeNull();
  });

  it('keeps the reviewed shot clear of names after damage expires', () => {
    const review = publishedBy({}, 1, {
      spectating: true,
      panel: 'log',
      canFocus: () => false,
    } as unknown as IBattleSurface);
    expect(review).toEqual(publishedBy({ publishFootprints: true }, 1));
  });

  it.each([0.55, 1, 2])(
    'publishes the same plates, models and HUD as shooting when a board opts in (scale %f)',
    (scale) => {
      const opted = publishedBy({ publishFootprints: true }, scale);
      const shooting = publishedBy({}, scale, {
        shooting: { id: 'none' },
        focusedId: null,
        canFocus: () => false,
      } as unknown as IBattleSurface);
      expect(opted).toEqual(shooting);
      expect(opted!.viewport).toEqual({
        x: VISIBLE.x * scale,
        y: VISIBLE.y * scale,
        width: VISIBLE.width * scale,
        height: VISIBLE.height * scale,
      });
      // Two model boxes, two name plates and the HUD control.
      expect(opted!.occupied).toHaveLength(5);
      expect(opted!.occupied).toEqual(expect.arrayContaining(HUD));
    },
  );
});
