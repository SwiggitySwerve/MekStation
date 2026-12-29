/** Ordering a strafing run: the hexes and weapons offered, and the order. */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { overflown, STRAFER } from '@/engine/__tests__/strafing.test-helpers';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { GameEventType, type IAttackDeclaredPayload } from '@/types/gameplay';

import { StrafeOrder } from '../StrafeOrder';

// jsdom has no native dialogs.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});

function show(
  altitude: number,
  live = overflown(altitude),
  friendName?: string,
) {
  const source = live.getSession();
  const session = friendName
    ? {
        ...source,
        units: source.units.map((unit) =>
          unit.id === 'friend' ? { ...unit, name: friendName } : unit,
        ),
      }
    : source;
  useGameplayStore.setState({ interactiveSession: live, session });
  render(
    <StrafeOrder
      disabled={false}
      context={{
        active: true,
        attackerId: STRAFER,
        unit: session.currentState.units[STRAFER] ?? null,
        weapons: [],
        session,
        grid: live.getGrid(),
        gunnery: 4,
        heatDissipation: 0,
        movementHeat: 0,
      }}
    />,
  );
  return live;
}

const targets = (live: ReturnType<typeof overflown>) =>
  live
    .getSession()
    .events.filter(({ type }) => type === GameEventType.AttackDeclared)
    .map(({ payload }) => (payload as IAttackDeclaredPayload).targetId);

it('keeps the weapon count, heat and odds beside Strafe when a weapon is removed', () => {
  show(3);
  fireEvent.click(screen.getByRole('button', { name: 'Strafe' }));
  const fire = screen.getByTestId('strafe-fire');
  const first = screen.getByLabelText('First Hex');
  expect(first).toHaveDisplayValue(/^First Hex 0,-?\d+$/);
  const chosen = screen.getAllByRole('checkbox', { checked: true });
  const scroll = chosen[0]!.closest('[data-battle-scroll]')!;
  expect(scroll.previousElementSibling).toHaveAttribute('data-wheel-rim');
  expect(fire.parentElement).toContainElement(screen.getByRole('status'));
  expect(fire).toHaveAccessibleDescription(/Heat 35.*foe.*To hit 8\+ \(42%\)/);
  fireEvent.click(chosen[0]!);
  expect(fire).toHaveAccessibleDescription(
    new RegExp(`${chosen.length - 1} weapons.*Heat 32`),
  );
});

it('offers the run over a foe and spares the friend', () => {
  const live = show(3);
  fireEvent.click(screen.getByRole('button', { name: 'Strafe' }));

  expect(screen.getByText(/To hit 8\+ \(42%\)/)).toBeInTheDocument();
  expect(screen.queryByText('(Friend)')).not.toBeInTheDocument();
  fireEvent.click(screen.getByTestId('strafe-fire'));
  expect(targets(live)).toHaveLength(1);
  expect(['foe', 'far']).toContain(targets(live)[0]);
});

it.each(['BattleMaster BLR-1G', 'Awesome AWS-8Q', 'Shadow Hawk SHD-2H'])(
  'keeps the single friendly warning with the odds for %s',
  (name) => {
    show(3, overflown(3), name);
    fireEvent.click(screen.getByRole('button', { name: 'Strafe' }));
    fireEvent.change(screen.getByLabelText('First Hex'), {
      target: { value: '0,-2' },
    });
    expect(screen.getByLabelText('Hexes')).toHaveValue(1);
    const fire = screen.getByTestId('strafe-fire');
    expect(fire).toBeEnabled();
    expect(fire).toHaveAccessibleDescription(
      `5 weapons · Heat 35 ${name} (Friend) To hit 8+ (42%)`,
    );
    expect(screen.getByText('(Friend)').parentElement).toHaveTextContent(
      '(Friend) To hit 8+ (42%)',
    );
  },
);

it('warns of a friend in a longer run', () => {
  show(3);
  fireEvent.click(screen.getByRole('button', { name: 'Strafe' }));
  fireEvent.change(screen.getByLabelText('First Hex'), {
    target: { value: '0,0' },
  });
  for (let hexes = 1; hexes < 3; hexes++)
    fireEvent.click(screen.getByRole('button', { name: /increase hexes/i }));
  expect(screen.getByText('(Friend)')).toBeInTheDocument();
  expect(screen.getByTestId('strafe-fire')).toHaveAccessibleDescription(
    /2 targets.*42%.*Friendly fire/,
  );
});

it('sends nothing without a weapon and leaves the missiles out', () => {
  const live = show(3);
  fireEvent.click(screen.getByRole('button', { name: 'Strafe' }));
  const boxes = screen.getAllByRole('checkbox');
  expect(boxes.some((box) => (box as HTMLInputElement).disabled)).toBe(true);
  boxes
    .filter((box) => (box as HTMLInputElement).checked)
    .forEach((box) => fireEvent.click(box));
  expect(screen.getByTestId('strafe-fire')).toBeDisabled();
  expect(screen.getByTestId('strafe-fire')).toHaveAccessibleDescription(
    /0 weapons.*Heat 0.*No weapon chosen/,
  );
  expect(targets(live)).toEqual([]);
});

it('is not offered above altitude 3', () => {
  show(4);
  expect(screen.queryByText('Strafe')).not.toBeInTheDocument();
});

it('names the building in a run and its odds', () => {
  const live = overflown(3);
  const { hexes } = live.getGrid();
  const hex = hexes.get('0,5');
  if (!hex) throw new Error('No hex');
  (hexes as Map<string, typeof hex>).set('0,5', {
    ...hex,
    terrain: JSON.stringify([
      { type: 'building', level: 1, buildingId: 'b', constructionFactor: 40 },
    ]),
  });
  show(3, live);
  fireEvent.click(screen.getByRole('button', { name: 'Strafe' }));
  fireEvent.change(screen.getByLabelText('First Hex'), {
    target: { value: '0,5' },
  });
  expect(screen.getByText('Building · Hex 0,5')).toBeInTheDocument();
  expect(screen.getByText(/To hit 4\+ \(92%\)/)).toBeInTheDocument();
});
