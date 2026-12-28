/**
 * "Ghost Targets" on the battle screen: before anyone fires, an Atlas with a
 * command console is offered its ghost target and no shots.
 */
import '@testing-library/jest-dom';
import { act, render, screen } from '@testing-library/react';
import React from 'react';

import {
  adapted,
  pilot,
  readCatalogUnit,
} from '@/engine/__tests__/catalogBattle';
import { GameEngine } from '@/engine/GameEngine';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { GamePhase, GameSide } from '@/types/gameplay';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import { GameplayLayout } from '../GameplayLayout';

const CONSOLE = 'battlemechs/2-star-league/experimental/Atlas AS7-D-DC';
const TARGET = 'battlemechs/2-star-league/standard/Atlas AS7-D';

function shootingTurn(optionalRules: readonly string[]) {
  const battle = new GameEngine({
    sequencedTurns: true,
    seed: 3,
    turnLimit: 8,
    mapRadius: 8,
    optionalRules,
  }).createInteractiveSession(
    [adapted(readCatalogUnit(CONSOLE), GameSide.Player, 'mine')],
    [adapted(readCatalogUnit(TARGET), GameSide.Opponent, 'theirs')],
    [pilot('mine', GameSide.Player), pilot('theirs', GameSide.Opponent)],
  );
  while (battle.getState().phase !== GamePhase.WeaponAttack) {
    const actor = battle.getActiveUnitId();
    if (actor) battle.passActivation(actor);
    else
      battle.advancePhase(
        pendingInitiativeWinner(battle.getSession()) ?? undefined,
      );
  }
  while (battle.getActiveUnitId() !== 'mine')
    battle.passActivation(battle.getActiveUnitId()!);
  useGameplayStore.getState().setInteractiveSession(battle);
  const { unitWeapons } = useGameplayStore.getState();
  const show = () => (
    <GameplayLayout
      session={battle.getSession()}
      selectedUnitId="mine"
      onUnitSelect={jest.fn()}
      onAction={jest.fn()}
      isPlayerTurn={true}
      unitWeapons={unitWeapons}
      interactiveSession={battle}
      playerSide={GameSide.Player}
    />
  );
  return { battle, show };
}

const protectItself = () =>
  screen.queryByRole('button', { name: 'Protect Itself' });
const shots = () => screen.queryAllByTestId('attack-intent-composer');

it('asks for the ghost target first and offers the shots afterwards', () => {
  const { battle, show } = shootingTurn(['ghost_targets']);
  const { rerender } = render(show());
  expect(protectItself()).toBeEnabled();
  expect(shots()).toHaveLength(0);

  battle.passActivation('mine');
  while (battle.getActiveUnitId() !== 'mine')
    battle.passActivation(battle.getActiveUnitId()!);
  act(() => useGameplayStore.setState({ session: battle.getSession() }));
  rerender(show());
  expect(protectItself()).toBeNull();
  expect(shots().length).toBeGreaterThan(0);
});

it('goes straight to the shots without the option', () => {
  render(shootingTurn([]).show());
  expect(protectItself()).toBeNull();
  expect(shots().length).toBeGreaterThan(0);
});
