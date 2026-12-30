import { render } from '@testing-library/react';
import React from 'react';

import {
  Facing,
  GameSide,
  TokenUnitType,
  type IMechToken,
} from '@/types/gameplay';

import { BattleViewer } from '../../battleSidesContext';
import {
  createTabletopProjection,
  projectTabletopVertex,
} from '../../HexMapDisplay/tabletopProjection';
import { sideLook } from '../../sideLook';
import {
  MechPartGroup,
  MechPartMaterial,
  type IMechPart,
} from '../../tabletop/mechKitParts';
import { MechPosture, measureMechModelBounds } from '../../tabletop/mechMesh';
import { sculptPalette } from '../../tabletop/mechPalette';
import { withMiniatureCanvas } from '../../tabletop/miniatureRendering/miniatureImage.test-helpers';
import { tabletopLabelModelBounds } from '../../tabletop/TabletopLabels.modelBounds';
import { TabletopMech } from '../../tabletop/TabletopMech';
import { useBattleMiniatures } from '../BattleMiniatures';

jest.mock('../BattleMiniatures', () => ({ useBattleMiniatures: jest.fn() }));
const read = jest.mocked(useBattleMiniatures);
const token: IMechToken = {
  unitId: 'd',
  name: 'Pilot',
  side: GameSide.Player,
  position: { q: 0, r: 0 },
  facing: Facing.North,
  isSelected: true,
  isValidTarget: false,
  isDestroyed: false,
  designation: 'A',
  unitType: TokenUnitType.Mech,
};
const plate: IMechPart = {
  id: 'arm',
  material: MechPartMaterial.Armor,
  group: MechPartGroup.Upper,
  center: [1, 2, 12],
  size: [11, 14, 12],
  bevel: 0,
};
const model = {
  parts: [plate],
  pose: { headingSteps: 0, twistSteps: 0, posture: MechPosture.Standing },
  palette: sculptPalette(GameSide.Player, false),
};
const tabletop = (step: 0 | 1 = 0) =>
  createTabletopProjection([token.position], new Map(), step);

it('measures the fitted equipment through all headings, separately for each body and posture', () => {
  const gun = { ...plate, center: [17, 38, 70] as const };
  const parts = [plate, gun];
  const withGun = tabletopLabelModelBounds(token, 0, parts);
  expect(withGun.top).toBeLessThan(
    tabletopLabelModelBounds(token, 0, [plate]).top - 25,
  );
  for (let i = 0; i < 6; i++) {
    const measured = measureMechModelBounds(
      parts,
      { ...model.pose, headingSteps: i },
      projectTabletopVertex,
    );
    expect(withGun.top).toBeLessThan(measured.minY);
    expect(withGun.halfWidth).toBeGreaterThan(measured.maxX);
  }
  expect(
    tabletopLabelModelBounds({ ...token, isProne: true }, 0, parts).top,
  ).not.toEqual(withGun.top);
});

it('draws a clickable silhouette with a pass-through image at the actual animated heading without replacing the base or wedge', () => {
  read.mockReturnValue(new Map([[token.unitId, model]]));
  withMiniatureCanvas(() => {
    const draw = (facing: number) => (
      <svg>
        <TabletopMech
          token={{ ...token, facing: facing as Facing }}
          projection={tabletop(1)}
          destroyed={false}
        />
      </svg>
    );
    const mounted = render(draw(0));
    const image = () =>
      mounted.container.querySelector('[data-miniature-render="smooth"]');
    expect(image()?.getAttribute('pointer-events')).toBe('none');
    expect(
      mounted
        .getByTestId('tabletop-mech-model')
        .querySelector('path')
        ?.getAttribute('d'),
    ).toMatch(/^M/);
    const href = image()?.getAttribute('href');
    mounted.rerender(draw(0.43));
    expect(image()?.getAttribute('href')).not.toEqual(href);
    expect(
      mounted.getByTestId('tabletop-mech').getAttribute('data-heading-steps'),
    ).toBe('1.43');
    expect(mounted.getByTestId('tabletop-mech-wedge')).toBeTruthy();
    expect(mounted.getByTestId('tabletop-mech-selection-ring')).toBeTruthy();
  });
});

it('paints the fitted armor pixels while keeping team markings and transient wrecks', () => {
  const painted = {
    ...model,
    palette: { ...model.palette, [MechPartMaterial.Armor]: '#ff0000' },
  };
  withMiniatureCanvas((frames) => {
    function draw(fitted: typeof model, destroyed = false) {
      read.mockReturnValue(new Map([[token.unitId, fitted]]));
      return (
        <svg>
          <TabletopMech
            token={token}
            projection={tabletop()}
            destroyed={destroyed}
          />
        </svg>
      );
    }
    const view = render(draw(model));
    const markings = () =>
      ['wedge', 'selection-ring'].map(
        (id) => view.getByTestId(`tabletop-mech-${id}`).outerHTML,
      );
    const team = markings();
    const reds = (pixels: Uint8ClampedArray) =>
      pixels.some((r, i) => i % 4 === 0 && r > pixels[i + 2] + 60);
    expect(reds(frames[0])).toBe(false);
    view.rerender(draw(painted));
    expect(reds(frames[frames.length - 1])).toBe(true);
    expect(markings()).toEqual(team);

    // An event can destroy the unit before the provider receives a new token.
    view.rerender(draw(painted, true));
    const transient = frames[frames.length - 1];
    expect(reds(transient)).toBe(false);
    view.unmount();
    render(draw({ ...model, palette: sculptPalette(token.side, true) }, true));
    expect(frames[frames.length - 1]).toEqual(transient);
  });
});

it('repaints the same fitted tabletop armour from blue to red for Bravo and preserves a blue Bravo model', () => {
  withMiniatureCanvas((frames) => {
    const draw = (viewer: GameSide | null, side: GameSide) => {
      // As the provider does, the fitted palette follows the viewer.
      const palette = sculptPalette(sideLook(side, viewer).paint, false);
      read.mockReturnValue(new Map([[token.unitId, { ...model, palette }]]));
      return (
        <BattleViewer.Provider value={viewer}>
          <svg>
            <TabletopMech
              token={{ ...token, side }}
              projection={tabletop()}
              destroyed={false}
            />
          </svg>
        </BattleViewer.Provider>
      );
    };
    const mounted = render(draw(null, GameSide.Player));
    mounted.rerender(draw(GameSide.Opponent, GameSide.Player));
    const tint = (frame: Uint8ClampedArray) =>
      frame.reduce(
        (sum, value, i) => (i % 4 === 0 ? sum + value - frame[i + 2] : sum),
        0,
      );
    expect(tint(frames[0])).toBeLessThan(0);
    expect(tint(frames[1])).toBeGreaterThan(0);
    mounted.rerender(draw(GameSide.Opponent, GameSide.Opponent));
    expect(frames[2]).toEqual(frames[0]);
  });
});

it('does not consult a fitted image or its dimensions for a last-known contact', () => {
  read.mockClear();
  const fogged = {
    ...token,
    fogStatus: 'lastKnown' as const,
    lastKnownPosition: { q: 1, r: 1 },
  };
  const { queryByTestId } = render(
    <svg>
      <TabletopMech token={fogged} projection={tabletop()} destroyed={false} />
    </svg>,
  );
  expect(queryByTestId('tabletop-mech-model')).toBeNull();
  expect(read).not.toHaveBeenCalled();
});
