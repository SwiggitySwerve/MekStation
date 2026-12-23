/**
 * The weapon list of a battle shows the guns as they are now: a Manticore whose
 * SRM 6 a critical jammed is not offered it (Tank.java:2083-2087,
 * TWGameManager.java:22658-22679).
 */
import '@testing-library/jest-dom';
import { act, render, screen } from '@testing-library/react';
import React from 'react';

import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { GameSide } from '@/types/gameplay';

import { GameplayLayout } from '../GameplayLayout';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const TANK = 'vehicles/Manticore Heavy Tank';

it('blocks the jammed gun, and says why, in the attack composer', () => {
  const battle = catalogBattle(ATLAS, 3, TANK);
  useGameplayStore.getState().setInteractiveSession(battle.session);
  const { unitWeapons } = useGameplayStore.getState();
  const laser = battle.attacker.weapons.find((w) =>
    /medium laser/i.test(w.name),
  )!;
  const srm = battle.target.weapons.find((w) => w.name === 'SRM 6')!;
  // The laser hits the turret; the critical jams its third gun, the SRM 6.
  battle.fire([laser.id], [6, 6, 6, 6, 3, 3, 5, 3, 1, 3, 3]);
  battle.nextWeaponPhase();
  const session = battle.session.getSession();

  render(
    <GameplayLayout
      session={session}
      selectedUnitId="target"
      onUnitSelect={jest.fn()}
      onAction={jest.fn()}
      isPlayerTurn={true}
      unitWeapons={unitWeapons}
      interactiveSession={battle.session}
      playerSide={GameSide.Opponent}
    />,
  );
  act(() => useGameplayStore.getState().focusAttackTarget('attacker'));

  expect(screen.getByTestId(`weapon-toggle-${srm.id}`)).toBeDisabled();
  expect(
    screen.getByTestId(`weapon-blocked-reason-${srm.id}`),
  ).toHaveTextContent('SRM 6 is jammed');
});
