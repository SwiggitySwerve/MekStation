/**
 * The narrow-screen record-sheet drawer applies the same visibility policy as
 * the desktop tray. An enemy the viewer can see is shown through the redacting
 * target inspector, never through the full record sheet. The full sheet would
 * expose the enemy's weapons, ammunition, pilot, skills and abilities.
 *
 * @spec openspec/specs/fog-of-war/spec.md
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';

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

const OWN = 'unit-player-1';
const ENEMY = 'unit-opponent-1';
const ENEMY_PILOT = createDemoPilotNames()[ENEMY];
const OWN_PILOT = createDemoPilotNames()[OWN];

function visibleEnemySession(): IGameSession {
  const base = createDemoSession();
  return { ...base, config: { ...base.config, fogOfWar: false } };
}

function renderNarrowLayout(selectedUnitId: string) {
  render(
    <GameplayLayout
      session={visibleEnemySession()}
      selectedUnitId={selectedUnitId}
      onUnitSelect={jest.fn()}
      onAction={jest.fn()}
      isPlayerTurn={true}
      unitWeapons={createDemoWeapons()}
      maxArmor={createDemoMaxArmor()}
      maxStructure={createDemoMaxStructure()}
      pilotNames={createDemoPilotNames()}
      heatSinks={createDemoHeatSinks()}
      unitSpas={createDemoUnitSpas()}
      playerSide={GameSide.Player}
    />,
  );
  fireEvent.click(screen.getByTestId('record-sheet-drawer-toggle'));
  return screen.getByTestId('record-sheet-drawer');
}

describe('narrow record-sheet drawer visibility', () => {
  const mmFn = window.matchMedia as jest.Mock;
  const originalImpl = mmFn.getMockImplementation();
  const originalInnerWidth = window.innerWidth;

  beforeEach(() => {
    mmFn.mockImplementation((query: string) => ({
      matches: /max-width:\s*1023/.test(query),
      media: query,
      onchange: null,
      addListener: jest.fn(),
      removeListener: jest.fn(),
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn(),
    }));
    Object.defineProperty(window, 'innerWidth', {
      writable: true,
      configurable: true,
      value: 800,
    });
  });

  afterEach(() => {
    if (originalImpl) {
      mmFn.mockImplementation(originalImpl);
    } else {
      mmFn.mockReset();
    }
    Object.defineProperty(window, 'innerWidth', {
      writable: true,
      configurable: true,
      value: originalInnerWidth,
    });
  });

  it('shows a visible enemy through the target inspector, not its record sheet', () => {
    const drawer = renderNarrowLayout(ENEMY);

    expect(within(drawer).getByTestId('inspector-target')).toBeInTheDocument();
    expect(within(drawer).queryByTestId('record-sheet')).toBeNull();
    expect(within(drawer).queryByTestId('weapons-section')).toBeNull();
    expect(within(drawer).queryByTestId('spa-section')).toBeNull();
    expect(within(drawer).queryByTestId('weapon-row-weapon-5')).toBeNull();
    expect(drawer.innerHTML).not.toContain(ENEMY_PILOT);
  });

  it('keeps the full record sheet for an own unit', () => {
    const drawer = renderNarrowLayout(OWN);

    expect(within(drawer).getByTestId('record-sheet')).toBeInTheDocument();
    expect(within(drawer).getByTestId('weapons-section')).toBeInTheDocument();
    expect(within(drawer).getByTestId('pilot-name')).toHaveTextContent(
      OWN_PILOT,
    );
    expect(within(drawer).queryByTestId('inspector-target')).toBeNull();
  });
});
