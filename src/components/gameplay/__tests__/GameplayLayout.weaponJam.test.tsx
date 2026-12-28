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
import { BATTLE_KINDS } from './addInteractiveCombatCoreUI.smoke.test-helpers';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const TANK = 'vehicles/Manticore Heavy Tank';

it.each(BATTLE_KINDS)(
  'blocks the jammed gun of %s, and says why, in the weapon menu',
  (_name, kind) => {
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
    const session = kind(battle.session.getSession());
    useGameplayStore.setState({ session });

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

    const gun = screen.getByTestId('weapon-pick-srm-6');
    expect(gun).toHaveAttribute('data-weapon-id', srm.id);
    expect(gun).toHaveAccessibleName(
      expect.stringContaining('SRM 6 is jammed'),
    );
    expect(screen.getByTestId('weapon-more-srm-6')).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    const volley = useGameplayStore.getState().attackIntent.assignments;
    expect(volley.map(({ weaponId }) => weaponId)).not.toContain(srm.id);
    // The other guns of the same menu shoot.
    expect(volley).not.toHaveLength(0);
  },
);
