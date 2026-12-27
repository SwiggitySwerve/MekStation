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
  // Arcs start shown and Shift+A hides them; LOS starts hidden and L shows it.
  // The layout once reset both to their defaults on the resulting re-render.
  it.each([
    {
      name: 'firing-arc overlay OFF after the A hotkey toggles it',
      key: { key: 'A', shiftKey: true },
      testId: 'overlay-toggle-arcs',
      before: 'true',
      after: 'false',
    },
    {
      name: 'LOS overlay ON after the L hotkey toggles it',
      key: { key: 'L' },
      testId: 'overlay-toggle-los',
      before: 'false',
      after: 'true',
    },
  ])('keeps the $name', ({ key, testId, before, after }) => {
    const { rerenderLayout } = renderLayout();
    const pressed = (value: string): void => {
      expect(screen.getByTestId(testId)).toHaveAttribute('aria-pressed', value);
    };

    pressed(before);
    fireEvent.keyDown(window, key);
    pressed(after);

    // The toggle must also survive an unrelated parent re-render with
    // fresh prop identities.
    rerenderLayout();
    pressed(after);
  });
});
