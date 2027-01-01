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
const force = (name: 'Your Force' | 'Opposition') =>
  screen.getByRole('region', { name });
const share = (value: number, of: number) =>
  `${Math.round((value / of) * 100)}%`;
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

it('shows each force once with its value, weight and pilots, and why the enemy differs', async () => {
  await review({ scenarioType: 'Defend', difficulty: 1, aiTier: 'Veteran' });
  const { opFor } = game().scenario!;
  // A Base Defense asks for 120% of the player's force.
  expect(opFor.targetBV).toBe(Math.round(2 * 1897 * 1.2));
  expect(shown('Asked For')).toContain(bv(opFor.targetBV));
  expect(shown('Asked For')).toContain('120% Base Defense');
  const { playerForce, opponentForce } = game();
  const enemy = opponentForce!;
  expect(force('Your Force')).toHaveTextContent('3,794 BV / 200 tons');
  expect(force('Your Force')).toHaveTextContent('Gunnery 4, Piloting 5');
  expect(force('Opposition')).toHaveTextContent(
    `${bv(enemy.totalBV)} / ${enemy.totalTonnage} tons`,
  );
  expect(force('Opposition')).toHaveTextContent(
    'Veteran · Gunnery 3, Piloting 4',
  );
  expect(shown('Enemy Strength')).toBe(
    `${share(enemy.totalBV, opFor.targetBV)} of asked`,
  );
  expect(balance()).toHaveTextContent(
    `The enemy has ${share(enemy.totalBV, playerForce.totalBV)} of your Battle Value (BV).`,
  );
  // The balance compares; the forces' own figures stand on their cards.
  expect(screen.getAllByText('Your Force')).toHaveLength(1);
  expect(within(balance()).queryByText(bv(playerForce.totalBV))).toBeNull();
  expect(within(balance()).queryByText(/Gunnery/)).toBeNull();
  const added = game().opponentForce!.totalBV - opFor.totalBV;
  expect(added).toBeGreaterThan(0);
  expect(balance()).toHaveTextContent(
    `Veteran pilots raise its value by ${bv(added)}.`,
  );
});

it('gives one figure when the scenario asks for as much as the player has', async () => {
  await review({ difficulty: 1 });
  const { playerForce, opponentForce, scenario } = game();
  expect(scenario!.opFor.targetBV).toBe(playerForce.totalBV);
  expect(balance()).toHaveTextContent(
    `The enemy has ${share(opponentForce!.totalBV, playerForce.totalBV)} of your Battle Value (BV).`,
  );
  expect(within(balance()).queryByText('Asked For')).toBeNull();
  expect(within(balance()).queryByText('Enemy Strength')).toBeNull();
});

it('explains a force that pilots lift above the target by the pilots first', async () => {
  await review({ aiTier: 'Elite' });
  const reasons = () =>
    within(balance())
      .getAllByRole('listitem')
      .map((item) => item.textContent!.replace(/[\d,]+/, 'N'));
  const become = (roster: number, withPilots: number) =>
    act(() => {
      const now = game();
      const { targetBV } = now.scenario!.opFor;
      useQuickGameStore.setState({
        game: {
          ...now,
          scenario: {
            ...now.scenario!,
            opFor: { ...now.scenario!.opFor, totalBV: targetBV * roster },
          },
          opponentForce: {
            ...now.opponentForce!,
            totalBV: targetBV * withPilots,
          },
        },
      });
    });
  become(0.8, 1.3);
  expect(balance()).toHaveTextContent('Stronger Than Asked');
  expect(reasons()[0]).toBe('Elite pilots raise its value by N BV.');
  expect(reasons()[1]).toMatch(/short|left/);
  become(1.6, 1.3);
  expect(balance()).toHaveTextContent('Stronger Than Asked');
  expect(reasons()).toEqual([
    'The last unit picked took the roster N BV past the target.',
    'Elite pilots lower its value by N BV.',
  ]);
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
  expect(force('Opposition')).toHaveTextContent(bv(opponentForce!.totalBV));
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
