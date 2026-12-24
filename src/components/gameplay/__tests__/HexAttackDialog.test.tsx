/** Picking woods as a target: the click, the weapons offered and the order. */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import {
  adjacent,
  roster,
  units,
} from '@/engine/__tests__/damageableCover.test-helpers';
import { InteractiveSession } from '@/engine/GameEngine';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { GameEventType, TerrainType } from '@/types/gameplay';
import { START_FIRES } from '@/utils/gameplay/hexFireId';
import { createGridFromHexTerrain } from '@/utils/gameplay/sessionTerrain';

import { useHexAttackPick } from '../HexAttackDialog';

function battle(minRange = 0, rules: readonly string[] = [], weaponCount = 1) {
  const grid = createGridFromHexTerrain(7, [
    {
      coordinate: adjacent,
      elevation: 0,
      features: [{ type: TerrainType.LightWoods, level: 1 }],
    },
  ]);
  const [shooter, defender] = units(weaponCount);
  const attacker = {
    ...shooter,
    weapons: shooter.weapons.map((weapon) => ({ ...weapon, minRange })),
  };
  const live = new InteractiveSession(
    7,
    10,
    new SeededRandom(42),
    grid,
    [attacker],
    [defender],
    roster,
    {},
    undefined,
    rules,
  );
  live.advancePhase();
  live.advancePhase();
  useGameplayStore.setState({
    interactiveSession: live,
    session: live.getSession(),
  });
  return { live, grid };
}

function Screen({
  live,
  grid,
  hex,
}: ReturnType<typeof battle> & { hex: { q: number; r: number } }) {
  const pick = useHexAttackPick({
    session: live.getSession(),
    grid,
    attackerId: 'attacker',
    onHexClick: () => undefined,
  });
  return (
    <>
      <button onClick={() => pick.onHexClick?.(hex)}>click hex</button>
      {pick.dialog}
    </>
  );
}

const declared = (live: InteractiveSession) =>
  live
    .getSession()
    .events.filter(({ type }) => type === GameEventType.HexAttackDeclared);

it('offers the woods of a clicked hex and sends the order', () => {
  const { live, grid } = battle();
  render(<Screen live={live} grid={grid} hex={adjacent} />);
  fireEvent.click(screen.getByText('click hex'));

  expect(screen.getByText('Shoot at Woods')).toBeInTheDocument();
  expect(screen.getByRole('checkbox')).toBeChecked();
  expect(screen.getByText(/To hit \d+\+|Always hits/)).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('hex-attack-fire'));

  expect(declared(live)).toHaveLength(1);
  expect(screen.queryByText('Shoot at Woods')).not.toBeInTheDocument();
});

it('sends nothing once every weapon is unchecked', () => {
  const { live, grid } = battle();
  render(<Screen live={live} grid={grid} hex={adjacent} />);
  fireEvent.click(screen.getByText('click hex'));
  fireEvent.click(screen.getByRole('checkbox'));
  expect(screen.getByTestId('hex-attack-fire')).toBeDisabled();
  expect(declared(live)).toEqual([]);
});

it('stays closed on a hex with nothing to shoot at', () => {
  const { live, grid } = battle();
  render(<Screen live={live} grid={grid} hex={{ q: 0, r: 0 }} />);
  fireEvent.click(screen.getByText('click hex'));
  expect(screen.queryByTestId('hex-attack-fire')).not.toBeInTheDocument();
});

it('states the chance to hit in percent', () => {
  // Range 9: gunnery 2, immobile -4 and minimum range +6 make 4+.
  const { live, grid } = battle(14);
  render(<Screen live={live} grid={grid} hex={adjacent} />);
  fireEvent.click(screen.getByText('click hex'));
  expect(screen.getByText(/To hit 4\+ \(92%\)/)).toBeInTheDocument();
});

it('offers to set the hex on fire with Starting Fires', () => {
  const { live, grid } = battle(0, [START_FIRES]);
  render(<Screen live={live} grid={grid} hex={adjacent} />);
  fireEvent.click(screen.getByText('click hex'));
  fireEvent.click(screen.getByRole('button', { name: 'Set on Fire' }));
  expect(screen.getByText('Set Hex on Fire')).toBeInTheDocument();
  expect(screen.getByText(/A hit lights it on 7\+/)).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('hex-attack-fire'));
  expect(declared(live)[0].payload).toMatchObject({ targetKind: 'ignite' });
});

it('keeps the unit firing when a weapon is left for another target', () => {
  const { live, grid } = battle(0, [], 2);
  useGameplayStore.getState().selectUnit('attacker');
  render(<Screen live={live} grid={grid} hex={adjacent} />);
  fireEvent.click(screen.getByText('click hex'));
  expect(
    screen.queryByRole('button', { name: 'Fire and Keep Shooting' }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getAllByRole('checkbox')[1]);
  fireEvent.click(
    screen.getByRole('button', { name: 'Fire and Keep Shooting' }),
  );
  expect(declared(live)).toHaveLength(1);
  expect(live.getSession().events.at(-1)).toBe(declared(live)[0]);
  expect(useGameplayStore.getState().ui.selectedUnitId).toBe('attacker');
});
