/**
 * Overlay-toggle survival tests for GameplayLayout.
 *
 * Each map layer is an independent display toggle. Audit 2026-06-09 G
 * cluster (remediation W5.1a) found the A (firing arcs) and L (line of
 * sight) hotkey toggles reverted within the same commit, because a
 * layout effect re-ran on every render and reset the layers to their
 * defaults.
 *
 * Contract under test: a manual overlay toggle must survive (a) the
 * re-render caused by the toggle itself and (b) subsequent unrelated
 * re-renders. Nothing but another toggle may change a layer.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import '@testing-library/jest-dom';
import {
  createDemoHeatSinks,
  createDemoMaxArmor,
  createDemoMaxStructure,
  createDemoPilotNames,
  createDemoSession,
  createDemoUnitSpas,
  createDemoWeapons,
} from '@/__fixtures__/gameplay';
import { GameplayLayout } from '@/components/gameplay/GameplayLayout';
import { GameSide, type IGameSession } from '@/types/gameplay';

/**
 * Render the full layout with demo data. Returns a `rerenderLayout`
 * helper that re-renders with fresh prop identities (new arrays /
 * callbacks) to simulate an unrelated parent re-render.
 */
function renderLayout() {
  const session: IGameSession = createDemoSession();
  const buildProps = () => ({
    session,
    selectedUnitId: null,
    onUnitSelect: jest.fn(),
    onAction: jest.fn(),
    isPlayerTurn: true,
    unitWeapons: createDemoWeapons(),
    maxArmor: createDemoMaxArmor(),
    maxStructure: createDemoMaxStructure(),
    pilotNames: createDemoPilotNames(),
    heatSinks: createDemoHeatSinks(),
    unitSpas: createDemoUnitSpas(),
    validTargetIds: [] as readonly string[],
    playerSide: GameSide.Player,
  });

  const view = render(<GameplayLayout {...buildProps()} />);
  const rerenderLayout = (): void => {
    view.rerender(<GameplayLayout {...buildProps()} />);
  };
  return { ...view, rerenderLayout };
}

describe('overlay hotkey toggles survive layout re-renders', () => {
  it('keeps the firing-arc overlay OFF after the A hotkey toggles it', () => {
    const { rerenderLayout } = renderLayout();

    // Firing arcs are visible by default.
    expect(screen.getByTestId('overlay-toggle-arcs')).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // Shift+A toggles the firing-arc overlay off. The regression reset
    // the layer to its default (visible) on the resulting re-render.
    fireEvent.keyDown(window, { key: 'A', shiftKey: true });
    expect(screen.getByTestId('overlay-toggle-arcs')).toHaveAttribute(
      'aria-pressed',
      'false',
    );

    // The toggle must also survive an unrelated parent re-render with
    // fresh prop identities.
    rerenderLayout();
    expect(screen.getByTestId('overlay-toggle-arcs')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('keeps the LOS overlay ON after the L hotkey toggles it', () => {
    const { rerenderLayout } = renderLayout();

    expect(screen.getByTestId('overlay-toggle-los')).toHaveAttribute(
      'aria-pressed',
      'false',
    );

    fireEvent.keyDown(window, { key: 'L' });
    expect(screen.getByTestId('overlay-toggle-los')).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    rerenderLayout();
    expect(screen.getByTestId('overlay-toggle-los')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});
