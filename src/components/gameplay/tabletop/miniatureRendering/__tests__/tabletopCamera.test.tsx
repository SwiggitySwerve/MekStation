/** @spec docs/miniature-weapon-mounts.md */
import { render } from '@testing-library/react';
import React from 'react';

import type { IMechToken, MapIsometricRotationStep } from '@/types/gameplay';

import { BattleMiniatureContext } from '../../../battleMiniatures/BattleMiniatureContext';
import { makeToken } from '../../../HexMapDisplay/__tests__/mapFixtures.test-helpers';
import { TabletopScaleContext } from '../../../HexMapDisplay/TabletopContext';
import { createTabletopProjection } from '../../../HexMapDisplay/tabletopProjection';
import { MechPartGroup, MechPartMaterial } from '../../mechKitParts';
import { MechPosture } from '../../mechMeshGround';
import { sculptPalette } from '../../mechPalette';
import { TabletopMech } from '../../TabletopMech';
import { withMiniatureCanvas } from '../miniatureImage.test-helpers';

it('reuses both the incoming and reframed densities on repeated board turns until fog hides the unit', () => {
  const token = makeToken({}) as IMechToken;
  const model = {
    parts: [
      {
        id: 'plate',
        group: MechPartGroup.Upper,
        material: MechPartMaterial.Armor,
        size: [5, 8, 6] as const,
        center: [1, 2, 8] as const,
        bevel: 0,
      },
    ],
    palette: sculptPalette(token.side, false),
    pose: {
      headingSteps: token.facing,
      twistSteps: 0,
      posture: MechPosture.Standing,
    },
  };
  const models = new Map([[token.unitId, model]]);
  function board(step: MapIsometricRotationStep, scale: number, fog = false) {
    const projection = createTabletopProjection(
      [token.position],
      new Map(),
      step,
    );
    return (
      <BattleMiniatureContext.Provider value={models}>
        <TabletopScaleContext.Provider value={scale}>
          <svg>
            <TabletopMech
              token={
                fog
                  ? {
                      ...token,
                      fogStatus: 'lastKnown',
                      lastKnownPosition: token.position,
                    }
                  : token
              }
              projection={projection}
              destroyed={false}
            />
          </svg>
        </TabletopScaleContext.Provider>
      </BattleMiniatureContext.Provider>
    );
  }

  withMiniatureCanvas((frames) => {
    const view = render(board(0, 1.05));
    const image = () =>
      view.container.querySelector('image')?.getAttribute('href');
    const start = image();
    // The camera first turns at the previous scale, then fits the new view
    // in a layout effect. These six steps cross the density boundary four times.
    const cycle = () => {
      let scale = 1.05;
      const views = [];
      for (const step of [1, 2, 3, 4, 5, 0] as const) {
        view.rerender(board(step, scale));
        views.push(image());
        scale = [1.05, 1.32, 1.13][step % 3];
        view.rerender(board(step, scale));
        views.push(image());
      }
      return views;
    };
    const first = cycle();
    expect(first[0]).not.toBe(first[1]);
    expect(first.at(-1)).toBe(start);
    expect(frames).toHaveLength(10);
    expect(cycle()).toEqual(first);
    expect(frames).toHaveLength(10);

    view.rerender(board(0, 1.05, true));
    expect(image()).toBeUndefined();
    view.rerender(board(0, 1.05));
    expect(frames).toHaveLength(11);
    expect(frames[10]).toEqual(frames[0]);
  });
});
