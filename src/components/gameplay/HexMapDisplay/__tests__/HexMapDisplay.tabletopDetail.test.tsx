import { fireEvent, render, screen, within } from '@testing-library/react';

import type { IMovementRangeHex } from '@/types/gameplay';

import { MovementType } from '@/types/gameplay';
import { hexagonOf } from '@/utils/gameplay/boardShape';

import {
  BattleSurface,
  type IBattleSurface,
} from '../../compactBattle/BattleSurface';
import { MovementTraces } from '../../turnSequence/MovementTraces';
import { HexMapDisplay } from '../HexMapDisplay';
import {
  makeToken,
  makeWeapon,
  GameSide,
} from './HexMapDisplay.combatProjection.test-helpers';
import { DESKTOP_SURFACE } from './mapViewport.test-helpers';

const run: IMovementRangeHex = {
  hex: { q: 1, r: 0 },
  mpCost: 7,
  terrainCost: 1,
  turningCost: 2,
  reachable: true,
  movementType: MovementType.Run,
  heatGenerated: 2,
};

function mount() {
  render(
    <HexMapDisplay
      size={hexagonOf(2)}
      projectionMode="tabletop"
      tokens={[]}
      selectedHex={null}
      movementRange={[
        run,
        {
          ...run,
          hex: { q: 0, r: 1 },
          automaticLandingRequired: true,
          automaticLandingMode: 'wige',
          automaticLandingDistance: 1,
          automaticLandingMinimumDistance: 5,
          automaticLandingReason: 'Below minimum airborne distance',
        },
      ]}
      highlightPath={[{ q: 0, r: 0 }, run.hex]}
      attackRange={[{ q: -1, r: 0 }]}
    />,
  );
}

describe('Tabletop player detail', () => {
  it('keeps one top-down price in battle and exposes its breakdown in View', () => {
    const map = document.createElement('div');
    const surface: IBattleSurface = {
      ...DESKTOP_SURFACE,
      map,
      panel: 'map',
      mapSection: 'View',
    };
    render(
      <BattleSurface.Provider value={surface}>
        <HexMapDisplay
          projectionMode="topDown"
          size={hexagonOf(2)}
          tokens={[]}
          selectedHex={null}
          movementRange={[run]}
          hoverMpCost={6}
        />
      </BattleSurface.Provider>,
    );
    const cell = screen.getByTestId('hex-1-0');
    // Ground overlays (including the route arrow) must not paint over the price.
    expect(within(cell).queryByTestId('hex-movement-badge-1-0')).toBeNull();
    expect(
      screen.getByTestId('hex-movement-badge-1-0').querySelector('text'),
    ).toHaveTextContent('R7');
    expect(screen.queryByTestId('hex-heat-badge-1-0')).toBeNull();
    expect(screen.queryByTestId('hex-movement-cost-badge-1-0')).toBeNull();
    fireEvent.mouseEnter(cell);
    expect(screen.getByTestId('hex-mp-badge-1-0')).toBeInTheDocument();
    expect(screen.queryByTestId('hex-movement-badge-1-0')).toBeNull();
    fireEvent.mouseLeave(cell);
    fireEvent.click(within(map).getByTestId('tabletop-details-toggle'));
    expect(screen.getByTestId('hex-heat-badge-1-0')).toBeInTheDocument();
    expect(
      screen.getByTestId('hex-movement-cost-badge-1-0'),
    ).toBeInTheDocument();
  });

  it('paints a crossed cost above the route, below the units and outside the pointer path', () => {
    const token = makeToken({
      unitId: 'actor',
      isSelected: true,
      position: { q: 0, r: 0 },
    });
    const path = [token.position, run.hex, { q: 2, r: 0 }];
    render(
      <HexMapDisplay
        size={hexagonOf(2)}
        projectionMode="tabletop"
        tokens={[token]}
        selectedHex={null}
        movementRange={[run]}
        hoverMpCost={6}
        svgOverlayChildren={
          <MovementTraces
            traces={[
              {
                id: token.unitId,
                friendly: true,
                path,
                draft: true,
                jumping: false,
                mode: MovementType.Run,
              },
            ]}
          />
        }
      />,
    );
    const trace = screen.getByTestId('movement-arrow');
    const model = screen.getByTestId('unit-token-actor');
    const check = (badge: Element) => {
      expect(badge).toHaveAttribute('pointer-events', 'none');
      expect(
        trace.compareDocumentPosition(badge) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(
        badge.compareDocumentPosition(model) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    };
    check(screen.getByTestId('hex-movement-badge-1-0'));
    fireEvent.mouseEnter(screen.getByTestId('hex-1-0'));
    expect(screen.queryByTestId('hex-movement-badge-1-0')).toBeNull();
    check(screen.getByTestId('hex-mp-badge-1-0'));
    fireEvent.mouseLeave(screen.getByTestId('hex-1-0'));
    check(screen.getByTestId('hex-movement-badge-1-0'));
  });

  it('keeps a single route cost, the planned path and warnings without a repeated cost breakdown', () => {
    mount();
    const cell = screen.getByTestId('hex-1-0');
    expect(cell).toHaveAccessibleName(/run reachable: 7 MP/i);
    expect(
      screen.getByTestId('hex-movement-badge-1-0').querySelector('text'),
    ).toHaveTextContent('R7');
    expect(
      within(cell).getByTestId('hex-path-step-badge-1-0'),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId('hex-automatic-landing-badge-0-1'),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('hex-projection-status-badge-1-0')).toBeNull();
    expect(screen.queryByTestId('hex-heat-badge-1-0')).toBeNull();
    expect(screen.queryByTestId('hex-movement-cost-badge-1-0')).toBeNull();
    expect(screen.queryByTestId('hex-projection-status-badge--1-0')).toBeNull();
  });

  it('restores the full data without changing the map order or the keyboard description', () => {
    mount();
    const detail = screen.getByRole('button', { name: 'Map details' });
    expect(detail).toHaveAttribute('aria-pressed', 'false');
    const cell = screen.getByTestId('hex-1-0');
    const original = cell.getAttribute('aria-label');
    fireEvent.mouseEnter(cell);
    expect(screen.getByTestId('hex-movement-tooltip')).not.toHaveTextContent(
      /Projection detail|Movement channel|Sources:/,
    );
    fireEvent.click(detail);
    expect(detail).toHaveAttribute('aria-pressed', 'true');
    for (const suffix of [
      'heat-badge',
      'movement-cost-badge',
      'projection-status-badge',
    ]) {
      expect(
        within(cell).getByTestId('hex-' + suffix + '-1-0'),
      ).toBeInTheDocument();
    }
    expect(screen.getByTestId('hex-movement-tooltip')).toHaveTextContent(
      'Projection detail',
    );
    expect(
      screen.getByTestId('hex-projection-status-badge--1-0'),
    ).toHaveTextContent('RNG');
    expect(cell.getAttribute('aria-label')).toBe(original);
    fireEvent.click(detail);
    expect(screen.queryByTestId('hex-heat-badge-1-0')).toBeNull();
    fireEvent.click(screen.getByTestId('projection-toggle'));
    expect(screen.queryByTestId('tabletop-details-toggle')).toBeNull();
    expect(screen.getByTestId('hex-heat-badge-1-0')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('projection-tabletop'));
    expect(screen.queryByTestId('hex-heat-badge-1-0')).toBeNull();
  });
  it('keeps real target badges, withholds labels from empty cells and restores them on request', () => {
    const active = makeToken({
      unitId: 'selected',
      isSelected: true,
      position: { q: 0, r: 0 },
    });
    const target = makeToken({
      unitId: 'target',
      side: GameSide.Opponent,
      position: { q: 0, r: -1 },
    });
    render(
      <HexMapDisplay
        projectionMode="tabletop"
        size={hexagonOf(2)}
        tokens={[active, target]}
        selectedHex={null}
        unitWeapons={{ selected: [makeWeapon()] }}
      />,
    );
    expect(screen.getByTestId('hex-combat-badge-0--1')).toBeInTheDocument();
    expect(screen.queryByTestId('hex-combat-badge-1-0')).toBeNull();
    expect(screen.queryAllByTestId(/^firing-arc-fill-/)).not.toHaveLength(0);
    fireEvent.click(screen.getByTestId('tabletop-details-toggle'));
    expect(screen.getByTestId('hex-combat-badge-1-0')).toBeInTheDocument();
  });

  it('reserves movement colours for reachable cells and restores full arcs on demand', () => {
    const active = makeToken({
      unitId: 'selected',
      isSelected: true,
      position: { q: 0, r: 0 },
    });
    render(
      <HexMapDisplay
        projectionMode="tabletop"
        size={hexagonOf(2)}
        tokens={[active]}
        selectedHex={null}
        movementRange={[run]}
      />,
    );
    const arcs = within(screen.getByTestId('firing-arc-overlay'));
    expect(arcs.queryAllByTestId(/^firing-arc-fill-/)).toHaveLength(0);
    expect(arcs.queryAllByTestId(/^firing-arc-shape-/)).not.toHaveLength(0);
    fireEvent.click(screen.getByTestId('tabletop-details-toggle'));
    expect(arcs.queryAllByTestId(/^firing-arc-fill-/)).not.toHaveLength(0);
  });
});
