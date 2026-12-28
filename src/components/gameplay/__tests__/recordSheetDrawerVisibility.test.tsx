/**
 * The sheet a small screen opens applies the same visibility policy as the one
 * of a wide screen. An enemy the viewer can see is shown through the redacting
 * target inspector, never through the full record sheet. The full sheet would
 * expose the enemy's weapons, ammunition, pilot, skills and abilities.
 */
import '@testing-library/jest-dom';
import { cleanup, render, screen, within } from '@testing-library/react';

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
import { useGameplayStore } from '@/stores/useGameplayStore';
import { GamePhase, GameSide, type IGameSession } from '@/types/gameplay';

import {
  BATTLE_KINDS,
  createInteractiveSessionStub,
  openUnitSheet,
} from './addInteractiveCombatCoreUI.smoke.test-helpers';

const OWN = 'unit-player-1';
const ENEMY = 'unit-opponent-1';
const ENEMY_PILOT = createDemoPilotNames()[ENEMY];
const OWN_PILOT = createDemoPilotNames()[OWN];

function visibleEnemySession(): IGameSession {
  const base = createDemoSession();
  return {
    ...base,
    config: { ...base.config, fogOfWar: false },
    currentState: { ...base.currentState, phase: GamePhase.Movement },
  };
}

function openNarrowSheet(
  kind: (typeof BATTLE_KINDS)[number][1],
  selectedUnitId: string,
) {
  const session = kind(visibleEnemySession());
  useGameplayStore.setState({ session });
  render(
    <GameplayLayout
      session={session}
      interactiveSession={createInteractiveSessionStub(session)}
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
  expect(screen.getByTestId('compact-battle')).toBeVisible();
  return openUnitSheet(selectedUnitId);
}

describe.each(BATTLE_KINDS)(
  'narrow record sheet visibility in %s',
  (_name, kind) => {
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
      cleanup();
      useGameplayStore.getState().reset();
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
      const sheet = openNarrowSheet(kind, ENEMY);

      expect(within(sheet).getByTestId('inspector-target')).toBeInTheDocument();
      expect(within(sheet).queryByTestId('record-sheet')).toBeNull();
      expect(within(sheet).queryByTestId('weapons-section')).toBeNull();
      expect(within(sheet).queryByTestId('spa-section')).toBeNull();
      expect(within(sheet).queryByTestId('weapon-row-weapon-5')).toBeNull();
      expect(sheet.innerHTML).not.toContain(ENEMY_PILOT);
    });

    it('keeps the full record sheet for an own unit', () => {
      const sheet = openNarrowSheet(kind, OWN);

      expect(within(sheet).getByTestId('record-sheet')).toBeInTheDocument();
      expect(within(sheet).getByTestId('weapons-section')).toBeInTheDocument();
      expect(within(sheet).getByTestId('pilot-name')).toHaveTextContent(
        OWN_PILOT,
      );
      expect(within(sheet).queryByTestId('inspector-target')).toBeNull();
    });
  },
);
