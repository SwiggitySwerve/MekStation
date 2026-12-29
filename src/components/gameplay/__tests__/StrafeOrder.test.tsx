/** Ordering a strafing run: the hexes and weapons offered, and the order. */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import { changeUnit } from '@/engine/__tests__/catalogBattle';
import { overflown, STRAFER } from '@/engine/__tests__/strafing.test-helpers';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { GameEventType, type IAttackDeclaredPayload } from '@/types/gameplay';

import {
  BattleSurface,
  type IBattleSurface,
} from '../compactBattle/BattleSurface';
import { DESKTOP_SURFACE } from '../HexMapDisplay/__tests__/mapViewport.test-helpers';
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
  names?: Readonly<Record<string, string>>,
  surface: IBattleSurface | null = null,
) {
  const source = live.getSession();
  const session = names
    ? {
        ...source,
        units: source.units.map((unit) => ({
          ...unit,
          name: names[unit.id] ?? unit.name,
        })),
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
    {
      wrapper: ({ children }) => (
        <BattleSurface.Provider value={surface}>
          {children}
        </BattleSurface.Provider>
      ),
    },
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
  expect(first).toHaveDisplayValue(/^0,-?\d+$/);
  const help =
    'Each weapon fires at every unit in these hexes, friends too, at their woods and buildings, and at nothing else this round.';
  expect(first).toHaveAccessibleDescription(help);
  expect(screen.getByRole('heading', { name: 'Strafe' })).toHaveAttribute(
    'title',
    help,
  );
  expect(screen.getByText(help)).toHaveClass('sr-only');
  const heading = screen
    .getByRole('heading', { name: 'Strafe' })
    .closest('[data-battle-heading]')!;
  expect(heading).not.toContainElement(first);
  expect(heading).toContainElement(
    screen.getByRole('button', { name: 'Cancel' }),
  );
  expect(heading).toContainElement(screen.getByTitle('5 weapons · Heat 35'));
  expect(
    heading.querySelector('[data-icon-name="armament"]'),
  ).toBeInTheDocument();
  expect(heading.querySelector('[data-icon-name="flame"]')).toBeInTheDocument();
  expect(screen.getByRole('dialog')).toHaveAccessibleName(
    'Strafe · fighter · Player',
  );
  expect(screen.getByTitle('fighter · Player')).toContainElement(
    screen.getByRole('heading', { name: 'Strafe' }),
  );
  expect(fire).toHaveAccessibleName('Fire Strafe');
  const medium = screen.getByRole('spinbutton', { name: 'Medium Laser' });
  expect(medium).toHaveValue(1);
  expect(medium).toHaveAttribute('min', '0');
  expect(medium).toHaveAttribute('max', '1');
  expect(medium).toHaveAccessibleDescription('Heat 3');
  const less = screen.getByRole('button', { name: 'Decrease Medium Laser' });
  const more = screen.getByRole('button', { name: 'Increase Medium Laser' });
  expect(more).toBeDisabled();
  const scroll = medium.closest('[data-battle-scroll]')!;
  expect(scroll.previousElementSibling).toHaveAttribute('data-wheel-rim');
  const forecast = screen.getByRole('status');
  expect(fire.parentElement).toContainElement(forecast);
  expect(forecast).toHaveTextContent('5 weapons · Heat 35');
  expect(scroll).toContainElement(first);
  expect(first.closest('[data-strafe-start]')).toContainElement(
    screen.getByTitle('foe'),
  );
  expect(scroll).toContainElement(screen.getByTitle('foe'));
  expect(fire).toHaveAccessibleDescription(/Heat 35.*foe.*To hit 8\+ 42%/);
  fireEvent.click(less);
  expect(medium).toHaveValue(0);
  expect(less).toBeDisabled();
  expect(forecast).toHaveTextContent('4 weapons · Heat 32');
  expect(fire).toHaveAccessibleDescription(
    '4 weapons · Heat 32 foe To hit 8+ 42%',
  );
  fireEvent.click(more);
  expect(medium).toHaveValue(1);
  expect(forecast).toHaveTextContent('5 weapons · Heat 35');
});

it('counts matching wing lasers in one row and fires the selected mounts in order', () => {
  const live = show(3);
  fireEvent.click(screen.getByRole('button', { name: 'Strafe' }));
  const count = screen.getByRole('spinbutton', { name: 'Large Laser' });
  const less = screen.getByRole('button', { name: 'Decrease Large Laser' });
  const more = screen.getByRole('button', { name: 'Increase Large Laser' });
  const medium = screen.getByRole('spinbutton', { name: 'Medium Laser' });
  expect(
    count.compareDocumentPosition(medium) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(screen.getByText('LRM 20')).not.toBeVisible();
  fireEvent.click(screen.getByText('Unavailable · 4'));
  expect(screen.getByText('LRM 20')).toBeVisible();
  expect(screen.getAllByText('Large Laser')).toHaveLength(1);
  expect(count).toHaveValue(4);
  expect(count).toHaveAccessibleDescription('Heat 8 each');
  expect(more).toBeDisabled();
  fireEvent.click(less);
  expect(count).toHaveValue(3);
  expect(screen.getByRole('status')).toHaveTextContent('4 weapons · Heat 27');
  fireEvent.change(count, { target: { value: '1' } });
  fireEvent.click(more);
  expect(count).toHaveValue(2);
  expect(screen.getByTestId('strafe-fire')).toHaveAccessibleDescription(
    '3 weapons · Heat 19 foe To hit 8+ 42%',
  );
  const mounts = live.getUnitWeapons(STRAFER);
  const nose = mounts.find(
    ({ name, location }) => name === 'Medium Laser' && location === 'NOSE',
  )!;
  const wings = mounts.filter(({ name }) => name === 'Large Laser');
  fireEvent.click(screen.getByTestId('strafe-fire'));
  const shot = live
    .getSession()
    .events.find(({ type }) => type === GameEventType.AttackDeclared);
  expect((shot?.payload as IAttackDeclaredPayload).weapons).toEqual([
    nose.id,
    wings[0]!.id,
    wings[1]!.id,
  ]);
});

it('keeps refused mounts and different heat or damage separate even with the same name', () => {
  const live = overflown(3);
  const mounts = live.getUnitWeapons(STRAFER);
  const wings = mounts.filter(({ name }) => name === 'Large Laser');
  jest.spyOn(live, 'getUnitWeapons').mockReturnValue(
    mounts.map((weapon) => {
      if (weapon === wings[0]) return { ...weapon, heat: weapon.heat + 1 };
      if (weapon === wings[1]) return { ...weapon, damage: weapon.damage + 1 };
      return weapon;
    }),
  );
  show(3, live);
  fireEvent.click(screen.getByRole('button', { name: 'Strafe' }));
  const large = screen.getAllByRole('spinbutton', { name: 'Large Laser' });
  expect(large).toHaveLength(3);
  expect(large[0]).toHaveValue(2);
  expect(large[1]).toHaveValue(1);
  expect(large[1]).toHaveAccessibleDescription('Heat 9');
  expect(large[2]).toHaveValue(1);
  expect(large[2]).toHaveAccessibleDescription('Heat 8');
  fireEvent.click(screen.getByText('Unavailable · 4'));
  const medium = screen.getAllByRole('checkbox', { name: 'Medium Laser' });
  expect(medium).toHaveLength(2);
  for (const rear of medium) {
    expect(rear).toBeDisabled();
    expect(rear).not.toBeChecked();
    expect(rear).toHaveAccessibleDescription(
      'No selected weapons can fire into the front arc',
    );
  }
});

it('shows both signed parts of the starting hex beside the unit on it', () => {
  const live = overflown(3);
  const start = { q: -12, r: -13 };
  changeUnit(live, 'foe', () => ({ position: start }));
  changeUnit(live, STRAFER, ({ combatState }) => {
    if (combatState?.kind !== 'aero' || !combatState.state.flight)
      throw new Error('No flight');
    const { state } = combatState;
    return {
      combatState: {
        ...combatState,
        state: {
          ...state,
          flight: { ...combatState.state.flight, path: [start] },
        },
      },
    };
  });
  show(3, live);
  fireEvent.click(screen.getByRole('button', { name: 'Strafe' }));
  expect(screen.getByLabelText('First Hex')).toHaveDisplayValue('-12,-13');
});

it('offers the run over a foe and spares the friend', () => {
  const live = show(3);
  fireEvent.click(screen.getByRole('button', { name: 'Strafe' }));

  expect(screen.getByText('To hit 8+')).toBeInTheDocument();
  expect(screen.getByText('42%')).toBeInTheDocument();
  expect(screen.queryByText('Friendly fire')).not.toBeInTheDocument();
  expect(screen.getByTestId('strafe-fire')).toHaveAttribute(
    'data-battle-action',
    'primary',
  );
  fireEvent.click(screen.getByTestId('strafe-fire'));
  expect(targets(live)).toHaveLength(1);
  expect(['foe', 'far']).toContain(targets(live)[0]);
});

it.each([
  ['BattleMaster BLR-1G', 'BattleMaster'],
  ['Awesome AWS-8Q', 'Awesome'],
  ['Shadow Hawk SHD-2H', 'Shadow Hawk'],
  ['Alacorn Heavy Tank Mk VII', 'Alacorn Heavy Tan…'],
  [
    'Mobile Long Tom Artillery LT-MOB-25F (Ammunition Loader Carriage)',
    'Long Tom Loader',
  ],
])('keeps the single friendly warning with the odds for %s', (name, label) => {
  show(3, overflown(3), { friend: name });
  fireEvent.click(screen.getByRole('button', { name: 'Strafe' }));
  fireEvent.change(screen.getByLabelText('First Hex'), {
    target: { value: '0,-2' },
  });
  expect(screen.getByLabelText('Hexes')).toHaveValue(1);
  const fire = screen.getByTestId('strafe-fire');
  expect(fire).toBeEnabled();
  const target = screen.getByRole('button', { name });
  expect(fire).toHaveAttribute('data-battle-action', 'danger');
  expect(fire).toHaveAttribute('data-danger-confirm');
  expect(target.closest('[data-strafe-start]')).toContainElement(
    screen.getByLabelText('First Hex'),
  );
  expect(
    target.closest('li')?.querySelector('[data-icon-name="warning"]'),
  ).toBeVisible();
  expect(
    screen.getByRole('list', { name: 'Targets in the Run' }),
  ).toContainElement(target);
  expect(target).toHaveAttribute('title', name);
  expect(target).toHaveAttribute('aria-expanded', 'false');
  expect(target.textContent).toBe(label);
  const status = within(screen.getByRole('status'));
  expect(status.getByText('Friendly fire')).toBeInTheDocument();
  expect(status.getByText('To hit 8+')).toBeInTheDocument();
  expect(status.getByText('42%')).toBeInTheDocument();
  expect(fire).toHaveAccessibleDescription(
    `5 weapons · Heat 35 ${name} Friendly fire To hit 8+ 42%`,
  );
  fireEvent.click(target);
  expect(target).toHaveAttribute('aria-expanded', 'true');
  expect(target).toHaveTextContent(name);
  expect(status.getByText('Friendly fire')).toBeInTheDocument();
  fireEvent.click(target);
  expect(target).toHaveAttribute('aria-expanded', 'false');
  expect(target.textContent).toBe(label);
});

it('numbers duplicate chassis only when both are in the run', () => {
  const live = overflown(3);
  changeUnit(live, 'far', () => ({ position: { q: 0, r: -1 } }));
  show(3, live, { foe: 'Wasp WSP-1A', far: 'Wasp WSP-1B' });
  fireEvent.click(screen.getByRole('button', { name: 'Strafe' }));
  fireEvent.change(screen.getByLabelText('First Hex'), {
    target: { value: '0,0' },
  });
  expect(screen.getByTitle('Wasp WSP-1A').textContent).toBe('Wasp 2');
  expect(screen.getByTitle('Wasp WSP-1B').textContent).toBe('Wasp 1');
  fireEvent.click(screen.getByRole('button', { name: /decrease hexes/i }));
  expect(screen.getByTitle('Wasp WSP-1A').textContent).toBe('Wasp');
  expect(screen.queryByTitle('Wasp WSP-1B')).toBeNull();
});

it('retains the visible map number when the other Wasp is outside the run', () => {
  const name = 'Wasp WSP-1A';
  const surface: IBattleSurface = {
    ...DESKTOP_SURFACE,
    systems: document.body,
    mapLabels: new Map([
      [
        'foe',
        {
          base: 'Wasp',
          full: 'Wasp 2',
          short: 'Wasp 2',
          accessible: name,
          ordinal: 2,
        },
      ],
    ]),
  };
  show(3, overflown(3), { foe: name, far: 'Wasp WSP-1B' }, surface);
  fireEvent.click(screen.getByRole('button', { name: 'Strafe' }));
  fireEvent.change(screen.getByLabelText('First Hex'), {
    target: { value: '0,0' },
  });
  expect(screen.getByTitle(name).textContent).toBe('Wasp 2');
  expect(screen.queryByTitle('Wasp WSP-1B')).toBeNull();
  expect(screen.getByTestId('strafe-fire')).toHaveAccessibleDescription(
    /Wasp WSP-1A/,
  );
});

it('names only visible starting hexes and tracks just the current targets until Cancel', () => {
  const markStrafeTargets = jest.fn();
  const surface: IBattleSurface = {
    ...DESKTOP_SURFACE,
    systems: document.body,
    markStrafeTargets,
    mapLabels: new Map([
      [
        'friend',
        {
          base: 'Wasp',
          full: 'Wasp 2',
          short: 'Wasp 2',
          accessible: 'Wasp WSP-1A',
          ordinal: 2,
        },
      ],
    ]),
  };
  show(
    3,
    overflown(3),
    { friend: 'Wasp WSP-1A', far: 'Concealed Locust' },
    surface,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Strafe' }));
  const first = screen.getByLabelText('First Hex');
  fireEvent.change(first, { target: { value: '0,0' } });
  expect(screen.getByTestId('strafe-fire')).not.toHaveAttribute(
    'data-danger-confirm',
  );
  expect(first).toHaveTextContent('Wasp 2');
  expect(first).not.toHaveTextContent('Concealed Locust');
  expect(markStrafeTargets).toHaveBeenLastCalledWith(new Set(['foe']));
  fireEvent.change(first, { target: { value: '0,-2' } });
  expect(markStrafeTargets).toHaveBeenLastCalledWith(new Set(['friend']));
  expect(screen.getByTestId('strafe-fire')).toHaveAttribute(
    'data-battle-action',
    'danger',
  );
  fireEvent.change(first, { target: { value: '0,0' } });
  expect(screen.getByTestId('strafe-fire')).toHaveAttribute(
    'data-battle-action',
    'primary',
  );
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Hexes' }), {
    target: { value: '3' },
  });
  expect(markStrafeTargets).toHaveBeenLastCalledWith(
    new Set(['foe', 'friend']),
  );
  expect(screen.getByTestId('strafe-fire')).toHaveAttribute(
    'data-battle-action',
    'danger',
  );
  for (const name of ['Large Laser', 'Medium Laser']) {
    fireEvent.change(screen.getByRole('spinbutton', { name }), {
      target: { value: '0' },
    });
  }
  expect(markStrafeTargets).toHaveBeenLastCalledWith(new Set());
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(markStrafeTargets).toHaveBeenLastCalledWith(undefined);
});

it.each([
  ['foe', '0,0', 'To hit 8+ 42%'],
  ['friend', '0,-2', 'Cannot be hit'],
] as const)(
  'keeps an unbroken %s name separate from the odds',
  (id, first, odds) => {
    const live = overflown(3);
    if (id === 'friend')
      changeUnit(live, STRAFER, () => ({ gunnery: 8, heat: 10 }));
    const name = 'LongUnbrokenName'.repeat(5);
    show(3, live, { [id]: name });
    fireEvent.click(screen.getByRole('button', { name: 'Strafe' }));
    fireEvent.change(screen.getByLabelText('First Hex'), {
      target: { value: first },
    });
    expect(screen.getByTestId('strafe-fire')).toHaveAccessibleDescription(
      `5 weapons · Heat 35 ${name} ${id === 'friend' ? 'Friendly fire ' : ''}${odds}`,
    );
    const target = screen.getByTitle(name);
    fireEvent.click(target);
    expect(target).toHaveTextContent(name);
    expect(target.closest('[data-battle-scroll]')).not.toContainElement(
      screen.getByRole('status'),
    );
    if (id === 'friend') expect(screen.queryByText(/%/)).toBeNull();
  },
);

it('warns of a friend in a longer run', () => {
  const name = 'LongUnbrokenName'.repeat(5);
  show(3, overflown(3), { friend: name });
  fireEvent.click(screen.getByRole('button', { name: 'Strafe' }));
  fireEvent.change(screen.getByLabelText('First Hex'), {
    target: { value: '0,0' },
  });
  for (let hexes = 1; hexes < 3; hexes++)
    fireEvent.click(screen.getByRole('button', { name: /increase hexes/i }));
  expect(
    within(screen.getByRole('status')).getByText('Friendly fire'),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('list', { name: 'Targets in the Run' }),
  ).toContainElement(screen.getByTitle(name));
  expect(screen.getAllByText('To hit 8+')).toHaveLength(2);
  expect(screen.getByTestId('strafe-fire')).toHaveAccessibleDescription(
    /Friendly fire.*2 targets.*42%/,
  );
});

it('sends nothing without a weapon and leaves the missiles out', () => {
  const live = show(3);
  fireEvent.click(screen.getByRole('button', { name: 'Strafe' }));
  fireEvent.click(screen.getByText('Unavailable · 4'));
  const boxes = screen.getAllByRole('checkbox');
  expect(boxes).toHaveLength(4);
  for (const box of boxes) expect(box).toBeDisabled();
  fireEvent.click(
    screen.getByRole('button', { name: 'Decrease Medium Laser' }),
  );
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Large Laser' }), {
    target: { value: '0' },
  });
  expect(
    screen.getByRole('button', { name: 'Decrease Large Laser' }),
  ).toBeDisabled();
  expect(screen.getByTestId('strafe-fire')).toBeDisabled();
  expect(screen.getByTestId('strafe-fire')).toHaveAccessibleDescription(
    /0 weapons.*Heat 0.*No weapon chosen/,
  );
  const first = screen.getByRole('button', { name: 'Cancel' });
  const reasons = screen.getByText('Unavailable · 4');
  first.focus();
  fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
  expect(reasons).toHaveFocus();
  fireEvent.keyDown(reasons, { key: 'Tab' });
  expect(first).toHaveFocus();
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
  expect(screen.getByTitle('Building · Hex 0,5')).toHaveTextContent(
    'Building · Hex 0,5',
  );
  expect(screen.getByText('To hit 4+')).toBeInTheDocument();
  expect(screen.getByText('92%')).toBeInTheDocument();
});
