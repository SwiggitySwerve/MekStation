/** What the player learns about the enemy force before a Quick Game starts. */
import '@testing-library/jest-dom';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import type { IQuickGameScenarioConfig } from '@/types/quickgame';

import { loadFactionForces } from '@/constants/scenario/rats/factionForces';
import { useQuickGameStore } from '@/stores/useQuickGameStore';

import { QuickGameReview } from '../QuickGameReview';
import { ScenarioConfigStep } from '../QuickGameSetupScenarioConfig';

const game = () => useQuickGameStore.getState().game!;
const balance = () => screen.getByRole('region', { name: 'Force Balance' });
const shown = (term: string) =>
  within(balance()).getByText(term).nextElementSibling?.textContent;
const bv = (value: number) => `${value.toLocaleString()} BV`;

async function review(
  config: Partial<IQuickGameScenarioConfig> = {},
  units = 2,
  unitBV = 1897,
): Promise<void> {
  const store = useQuickGameStore.getState();
  store.startNewGame();
  for (let i = 0; i < units; i++)
    store.addUnit({
      sourceUnitId: 'atlas-as7-d',
      name: 'Atlas AS7-D',
      chassis: 'Atlas',
      variant: 'AS7-D',
      bv: unitBV,
      tonnage: 100,
      gunnery: 4,
      piloting: 5,
      maxArmor: {},
      maxStructure: {},
    });
  store.setScenarioConfig(config);
  store.generateScenario();
  await waitFor(() => expect(game().scenario).toBeDefined());
  render(<QuickGameReview />);
}

const idle = () =>
  waitFor(() => expect(useQuickGameStore.getState().isLoading).toBe(false));

beforeAll(loadFactionForces);
afterEach(() => act(() => useQuickGameStore.getState().clearGame()));

it('shows the asked-for and actual Battle Value, pilots and why they differ', async () => {
  await review({ scenarioType: 'Defend', difficulty: 1, aiTier: 'Veteran' });
  const { opFor } = game().scenario!;
  // A Defensive Hold asks for 120% of the player's force.
  expect(opFor.targetBV).toBe(Math.round(2 * 1897 * 1.2));
  expect(shown('Asked For')).toContain(bv(opFor.targetBV));
  expect(shown('Asked For')).toContain('120% Defensive Hold');
  expect(shown('Actual')).toContain(bv(game().opponentForce!.totalBV));
  expect(shown('Enemy Pilots')).toBe('Veteran · Gunnery 3, Piloting 4');
  expect(shown('Your Pilots')).toBe('Gunnery 4, Piloting 5');
  const added = game().opponentForce!.totalBV - opFor.totalBV;
  expect(added).toBeGreaterThan(0);
  expect(balance()).toHaveTextContent(
    `Veteran pilots raise its value by ${bv(added)}.`,
  );
});

it('says when the roster ran out of places', async () => {
  // No two 'Mechs are worth twice a 6,000 BV unit.
  await review({ difficulty: 2 }, 1, 6000);
  const { opFor } = game().scenario!;
  expect(opFor.units).toHaveLength(2);
  expect(opFor.totalBV).toBeLessThan(opFor.targetBV * 0.85);
  expect(balance()).toHaveTextContent('Weaker Than Asked');
  expect(balance()).toHaveTextContent(
    `The roster stops at 2 units for a force of your size, ${bv(opFor.targetBV - opFor.totalBV)} short.`,
  );
});

it('draws another opponent and keeps the force, map and scenario', async () => {
  await review({ modifierCount: 2 });
  const before = game();
  const machines = () => game().opponentForce!.units.map((u) => u.sourceUnitId);
  const old = machines();
  await userEvent.click(
    screen.getByRole('button', { name: 'Another Opponent' }),
  );
  await idle();
  expect([...machines()].sort()).not.toEqual([...old].sort());
  const { scenario, opponentForce, ...rest } = game();
  const { scenario: oldScenario, opponentForce: _old, ...oldRest } = before;
  expect(rest).toEqual(oldRest);
  expect({ ...scenario, opFor: null }).toEqual({ ...oldScenario, opFor: null });
  expect(scenario!.opFor.targetBV).toBe(oldScenario!.opFor.targetBV);
  expect(shown('Actual')).toContain(bv(opponentForce!.totalBV));
  expect(
    screen.getAllByText(opponentForce!.units[0].name).length,
  ).toBeGreaterThan(0);
});

it('expects the same Battle Value on the setup screen as the scenario asks for', async () => {
  await review({ scenarioType: 'Defend', difficulty: 1 });
  const asked = game().scenario!.opFor.targetBV;
  render(<ScenarioConfigStep />);
  expect(
    screen.getByText('Expected Opposition').nextElementSibling,
  ).toHaveTextContent(`~${bv(asked)}`);
});

it('keeps an edit made while the unit lists load, and leaves a closed game closed', async () => {
  await review();
  const store = () => useQuickGameStore.getState();
  act(() => {
    store().drawAnotherOpponent();
    store().setScenarioConfig({ aiTier: 'Elite' });
  });
  await idle();
  expect(game().scenarioConfig.aiTier).toBe('Elite');
  expect(game().opponentForce!.units[0].gunnery).toBe(2);
  act(() => {
    store().generateScenario();
    store().clearGame();
  });
  await idle();
  expect(store().game).toBeNull();
});
