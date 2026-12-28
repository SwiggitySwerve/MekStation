/** The "Aim At" and fire mode choices of the attack composer. */
import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IAttackComposerContext } from '@/lib/battle-session/planning/attackComposerContext';
import type { IAttackIntentState, WeaponFireMode } from '@/types/gameplay';

import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { createRecoveredGridFromSession } from '@/engine/InteractiveSession.recovery';
import { selectVolleyGroups } from '@/lib/battle-session/planning/attackIntent';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { deriveSupplementalDisplayData } from '@/stores/useGameplayStore.session';

import { MapMenuContext } from '../../compactBattle/MapMenu';
import { AimControl, WeaponAimControl } from '../AimControl';
import { AttackIntentComposer } from '../AttackIntentComposer';
import {
  buildAimControl,
  buildWeaponPaletteRows,
} from '../AttackIntentComposer.model';

const battle = catalogBattle(
  'battlemechs/4-clan-invasion/advanced/Argus AGS-4D',
  3,
);
const session = battle.session.getSession();
const context = {
  active: true,
  unit: session.currentState.units.attacker,
  attackerId: 'attacker',
  weapons: deriveSupplementalDisplayData(battle.session).unitWeapons.attacker,
  session,
  grid: createRecoveredGridFromSession(session),
  gunnery: 4,
  heatDissipation: 10,
  movementHeat: 0,
} as IAttackComposerContext;
const idOf = (name: string) =>
  context.weapons.find((weapon) => weapon.name === name)!.id;

function assigned(name: string, mode?: WeaponFireMode): IAttackIntentState {
  return {
    focusedTargetId: 'target',
    composedTwist: null,
    assignments: [{ weaponId: idOf(name), targetId: 'target', mode }],
  };
}

describe('Aim At', () => {
  it('is offered only when an assigned weapon may aim', () => {
    expect(buildAimControl(assigned('LRM 10'), context)).toBeNull();
    expect(
      buildAimControl(assigned('Rotary AC/5', 'Burst2'), context),
    ).toBeNull();
    const aim = buildAimControl(assigned('Rotary AC/5'), context);
    expect(aim?.options.map(({ label }) => label)).toEqual([
      'Center Torso',
      'Left Torso',
      'Right Torso',
      'Left Arm',
      'Right Arm',
      'Left Leg',
      'Right Leg',
    ]);
  });

  it('aims the volley and shows it on the weapon', () => {
    useGameplayStore.setState({ attackIntent: assigned('ER Medium Laser') });
    const intent = () => useGameplayStore.getState().attackIntent;
    render(<AimControl aim={buildAimControl(intent(), context)!} />);
    const choice = screen.getByRole('combobox', { name: 'Aim At' });

    fireEvent.change(choice, { target: { value: 'left_leg' } });
    expect(selectVolleyGroups(intent())[0].aimedLocation).toBe('left_leg');
    const row = buildWeaponPaletteRows(intent(), context).find(
      ({ weaponId }) => weaponId === idOf('ER Medium Laser'),
    );
    expect(row?.aimedAt).toBe('Left Leg');

    fireEvent.change(choice, { target: { value: '' } });
    expect(selectVolleyGroups(intent())[0].aimedLocation).toBeUndefined();
  });
});

describe('the fire mode button on a phone', () => {
  it('goes through every rate of a Rotary autocannon and back', () => {
    const rotary = idOf('Rotary AC/5');
    useGameplayStore.setState({ attackIntent: assigned('Rotary AC/5') });
    render(<AttackIntentComposer context={context} compact />);
    const seen = Array.from({ length: 6 }, () => {
      const button = screen.getByTestId(`weapon-mode-${rotary}`);
      // The name has the mode; the face has the count beside its picture.
      const label = button.getAttribute('title')?.replace('Fire mode: ', '');
      expect(button.querySelector('svg')).not.toBeNull();
      expect(button).toHaveTextContent(label!.split(' ')[0]);
      expect(button.textContent).not.toMatch(/[a-z]/i);
      fireEvent.click(button);
      return label;
    });

    expect(seen).toEqual([
      '1 Shot',
      '2 Shots',
      '3 Shots',
      '4 Shots',
      '5 Shots',
      '6 Shots',
    ]);
    expect(screen.getByTestId(`weapon-mode-${rotary}`)).toHaveAttribute(
      'title',
      'Fire mode: 1 Shot',
    );
  });
});

describe('the same choices in the orders menu', () => {
  /** The composer with the menu of a unit open over the board. */
  function openMenuOf(unitId: string): () => string[] {
    const orders = document.body.appendChild(document.createElement('div'));
    render(
      <MapMenuContext.Provider
        value={{
          open: jest.fn(),
          close: jest.fn(),
          unitId,
          acting: unitId === 'attacker',
          orders,
        }}
      >
        <AttackIntentComposer context={context} compact />
      </MapMenuContext.Provider>,
    );
    return () =>
      Array.from(orders.querySelectorAll('[role="menuitem"]'), (item) =>
        Array.from(item.children, (part) => part.textContent).join(' '),
      );
  }
  const intent = () => useGameplayStore.getState().attackIntent;
  const pick = (name: string) =>
    fireEvent.click(screen.getByRole('menuitem', { name }));

  it('aims at a location of the chosen target from its own menu', () => {
    useGameplayStore.setState({ attackIntent: assigned('ER Medium Laser') });
    const offered = openMenuOf('target');
    expect(offered()).toHaveLength(7);
    pick('Aim: Left Leg');
    expect(selectVolleyGroups(intent())[0].aimedLocation).toBe('left_leg');
    expect(offered()).not.toContain('Aim: Left Leg');
    pick('No Aim');
    expect(selectVolleyGroups(intent())[0].aimedLocation).toBeUndefined();
  });

  it("sets the rate of fire of an assigned gun from the acting unit's menu", () => {
    useGameplayStore.setState({ attackIntent: assigned('Rotary AC/5') });
    const offered = openMenuOf('attacker');
    expect(offered()).toEqual(
      [2, 3, 4, 5, 6].map((shots) => `Rotary AC/5 ${shots} Shots`),
    );
    pick('Rotary AC/5 3 Shots');
    expect(intent().assignments[0].mode).toBe('Burst3');
    expect(offered()).toContain('Rotary AC/5 1 Shot');
  });
});

describe('the aim of one weapon', () => {
  const laser = idOf('ER Medium Laser');
  const rotary = idOf('Rotary AC/5');
  const intent = () => useGameplayStore.getState().attackIntent;
  const rowOf = (weaponId: string) =>
    buildWeaponPaletteRows(intent(), context).find(
      (row) => row.weaponId === weaponId,
    );

  it('replaces the aim of the target for that weapon alone', () => {
    useGameplayStore.setState({
      attackIntent: {
        focusedTargetId: 'target',
        composedTwist: null,
        assignments: [laser, rotary].map((weaponId) => ({
          weaponId,
          targetId: 'target',
        })),
        aimedLocations: { target: 'left_leg' },
      },
    });
    const { setWeaponAim, setAimedLocation } = useGameplayStore.getState();

    setWeaponAim(rotary, 'right_arm');
    expect(selectVolleyGroups(intent())[0]).toMatchObject({
      aimedLocationsByWeaponId: { [laser]: 'left_leg', [rotary]: 'right_arm' },
    });
    expect(selectVolleyGroups(intent())[0]).not.toHaveProperty('aimedLocation');
    expect(rowOf(rotary)?.aimedAt).toBe('Right Arm');
    expect(rowOf(laser)?.aimedAt).toBe('Left Leg');

    setWeaponAim(rotary, null);
    expect(selectVolleyGroups(intent())[0].aimedLocationsByWeaponId).toEqual({
      [laser]: 'left_leg',
    });
    expect(rowOf(rotary)?.aimedAt).toBeNull();

    setAimedLocation('target', 'center_torso');
    expect(selectVolleyGroups(intent())[0].aimedLocation).toBe('center_torso');
    expect(rowOf(rotary)?.aimedAt).toBe('Center Torso');
  });

  it('is chosen on the weapon itself', () => {
    useGameplayStore.setState({ attackIntent: assigned('ER Medium Laser') });
    const phone = render(
      <WeaponAimControl
        row={
          buildWeaponPaletteRows(intent(), context).find(
            ({ weaponId }) => weaponId === laser,
          )!
        }
        prefix="This Shot"
      />,
    );
    // Beside the choice for all weapons, this one says which shot it means.
    expect(
      screen.getByRole('option', { name: 'This Shot: None' }),
    ).toBeInTheDocument();
    phone.unmount();

    render(<AttackIntentComposer context={context} />);
    fireEvent.change(
      screen.getByRole('combobox', { name: 'ER Medium Laser aim' }),
      { target: { value: 'left_arm' } },
    );
    expect(selectVolleyGroups(intent())[0].aimedLocationsByWeaponId).toEqual({
      [laser]: 'left_arm',
    });
  });
});

describe('Called Shots', () => {
  const laser = idOf('ER Medium Laser');
  const intent = () => useGameplayStore.getState().attackIntent;
  const withRule = {
    ...context,
    session: {
      ...session,
      config: {
        ...session.config,
        optionalRules: ['tacops_called_shots'],
      },
    },
  } as IAttackComposerContext;
  const call = { name: 'ER Medium Laser called shot' };

  it('is chosen on the weapon, and is not offered with the rule off', () => {
    useGameplayStore.setState({
      attackIntent: assigned('ER Medium Laser'),
    });
    const off = render(<AttackIntentComposer context={context} />);
    expect(screen.queryByRole('combobox', call)).toBeNull();
    off.unmount();

    render(<AttackIntentComposer context={withRule} />);
    fireEvent.change(screen.getByRole('combobox', call), {
      target: { value: 'left' },
    });
    expect(selectVolleyGroups(intent())[0].calledShots).toEqual({
      [laser]: 'left',
    });
  });

  it('takes the place of an aim, and an aim takes its place', () => {
    useGameplayStore.setState({
      attackIntent: {
        ...assigned('ER Medium Laser'),
        aimedLocations: { target: 'left_leg' },
      },
    });
    const id = idOf('ER Medium Laser');
    const { setWeaponCall, setWeaponAim, setAimedLocation } =
      useGameplayStore.getState();

    setWeaponCall(id, 'high');
    expect(selectVolleyGroups(intent())[0]).toMatchObject({
      calledShots: { [id]: 'high' },
    });
    expect(selectVolleyGroups(intent())[0]).not.toHaveProperty(
      'aimedLocationsByWeaponId',
    );
    setAimedLocation('target', null);
    expect(intent().assignments[0].call).toBe('high');
    setWeaponAim(id, 'left_arm');
    expect(selectVolleyGroups(intent())[0]).not.toHaveProperty('calledShots');
    setWeaponCall(id, 'low');
    setAimedLocation('target', 'left_leg');
    expect(selectVolleyGroups(intent())[0]).not.toHaveProperty('calledShots');
  });
});
